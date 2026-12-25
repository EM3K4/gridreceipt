#!/usr/bin/env bash
# Tests pull-image.sh with a fake `docker` command, so nothing is downloaded and no pause is waited for.
set -euo pipefail
cd "$(dirname "$0")"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/bin"

# Each line of $work/replies is one `docker pull` result: "ok", or the error to fail with.
cat >"$work/bin/docker" <<'FAKE'
#!/usr/bin/env bash
if [ "$1 $2" = "image inspect" ]; then [ -e "$FAKE_WORK/present" ]; exit; fi
[ "$1" = pull ] || { echo "unexpected docker $*" >&2; exit 99; }
echo "$2" >>"$FAKE_WORK/pulls"
reply="$(sed -n "$(wc -l <"$FAKE_WORK/pulls")p" "$FAKE_WORK/replies")"
[ "$reply" = ok ] && exit 0
echo "$reply" >&2
exit 7
FAKE
# Records the pauses instead of waiting.
cat >"$work/bin/sleep" <<'FAKE'
#!/usr/bin/env bash
echo "$1" >>"$FAKE_WORK/sleeps"
FAKE
chmod +x "$work/bin/docker" "$work/bin/sleep"

failed=0
# check <name> <expected status> <expected pulls> <expected pauses> <text expected in the output> <reply...>
check() {
  local name="$1" want_status="$2" want_pulls="$3" want_sleeps="$4" want_text="$5" status=0 output pulls sleeps
  shift 5
  : >"$work/pulls"
  : >"$work/sleeps"
  printf '%s\n' "$@" >"$work/replies"
  output="$(FAKE_WORK="$work" PATH="$work/bin:$PATH" bash ./pull-image.sh example.test/image@sha256:a429b 2>&1)" || status=$?
  pulls="$(grep -c . "$work/pulls" || true)"
  sleeps="$(paste -sd' ' "$work/sleeps")"
  if [ "$status" = "$want_status" ] && [ "$pulls" = "$want_pulls" ] && [ "$sleeps" = "$want_sleeps" ] && grep -qF -- "$want_text" <<<"$output"; then
    echo "PASS $name"
  else
    failed=1
    printf 'FAIL %s: status=%s pulls=%s pauses=[%s]\n%s\n' "$name" "$status" "$pulls" "$sleeps" "$output"
  fi
}

limit='docker: toomanyrequests: Rate exceeded'
check "succeeds first time" 0 1 "" "Downloaded." ok
check "succeeds after one rate limit" 0 2 "15" "Downloaded." "$limit" ok
check "succeeds on the last retry" 0 4 "15 30 60" "Downloaded." "$limit" "$limit" "$limit" ok
check "gives up after three retries, keeping the error and status" 7 4 "15 30 60" "$limit" "$limit" "$limit" "$limit" "$limit" ok

for error in \
  'received unexpected HTTP status: 429 Too Many Requests' \
  'unexpected status code 429' \
  'received unexpected HTTP status: 503 Service Unavailable' \
  'net/http: TLS handshake timeout' \
  'read tcp 10.0.0.1:443: connection reset by peer' \
  'dial tcp: lookup example.test: no such host' \
  'failed to copy: httpReadSeeker: failed open: unexpected EOF'; do
  check "retries: $error" 0 2 "15" "Downloaded." "$error" ok
done

for error in \
  'manifest for example.test/image@sha256:a429b not found: manifest unknown' \
  'pull access denied, repository does not exist or may require authorization' \
  'no space left on device' \
  'Cannot connect to the Docker daemon at unix:///var/run/docker.sock: connection refused'; do
  check "doesn't retry: $error" 7 1 "" "$error" "$error" ok
done

check "stops retrying when the error becomes permanent" 7 2 "15" "manifest unknown" "$limit" "manifest unknown" ok
touch "$work/present"
check "skips the download when the image is present" 0 0 "" "already on this computer" ok

exit "$failed"
