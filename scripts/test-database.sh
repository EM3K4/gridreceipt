#!/usr/bin/env bash
# Applies every migration to an empty, disposable database and runs the pgTAP tests in supabase/tests.
#
# The database is a new container with no network, no published ports and a random name. It never
# connects to the local Supabase stack or a hosted project, and only that container is removed.
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE="public.ecr.aws/supabase/postgres:17.12.0.009@sha256:284152f16ba3f38a86092f53e7b9b7a42a32d01ef9f1f23d430413a1af3b22a5"
NAME="gridreceipt_dbtest_$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')"

trap 'docker rm --force --volumes "$NAME" >/dev/null 2>&1 || true' EXIT

bash scripts/pull-image.sh "$IMAGE"

# --pull never: the step above is the only download, so a failure there can't be repeated unseen here.
docker run --detach --pull never --name "$NAME" --network none \
  --env POSTGRES_PASSWORD=disposable "$IMAGE" >/dev/null

ready=""
for _ in $(seq 1 60); do
  # The image restarts PostgreSQL once while it initializes, so wait for that to finish too.
  # grep reads the whole log (no -q), so pipefail can't trip on an early exit.
  if docker logs "$NAME" 2>&1 | grep -a 'PostgreSQL init process complete' >/dev/null \
    && docker exec "$NAME" pg_isready -q -h 127.0.0.1 -U postgres; then
    ready=yes
    break
  fi
  sleep 2
done
if [ -z "$ready" ]; then
  echo "The test database didn't start:"
  docker logs --tail 40 "$NAME"
  exit 1
fi

run_sql() {
  docker exec --interactive --env PGPASSWORD=disposable "$NAME" \
    psql -U postgres -h 127.0.0.1 -d postgres -v ON_ERROR_STOP=1 -qAtX < "$1"
}

for migration in supabase/migrations/*.sql; do
  echo "Applying $(basename "$migration")"
  run_sql "$migration"
done

failed=0
for test in supabase/tests/*.test.sql; do
  status=0
  output="$(run_sql "$test" 2>&1)" || status=$?
  passed="$(grep -c '^ok ' <<<"$output" || true)"
  # psql succeeds even when an assertion fails, so read the results. finish() prints the plan
  # ("1..N") last; if it is missing or doesn't match, the file stopped early.
  if [ "$status" -eq 0 ] && [ "$passed" -gt 0 ] \
    && ! grep -q '^not ok ' <<<"$output" && grep -qx "1\.\.$passed" <<<"$output"; then
    echo "PASS $(basename "$test") ($passed assertions)"
  else
    failed=1
    echo "FAIL $(basename "$test")"
    grep -v '^ok ' <<<"$output" || true
  fi
done
exit "$failed"
