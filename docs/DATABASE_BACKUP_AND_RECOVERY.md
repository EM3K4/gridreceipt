# Database backup and recovery

How to check, restore and verify a backup of the local GridReceipt PostgreSQL database. It is based on
a backup and an isolated restore test, both completed on 25 December 2026. Later that day every command
block below was run exactly as written, in order, against a second disposable container (the rehearsal).

**Status labels.** Every procedure carries one of these:

| Label | Meaning |
| --- | --- |
| **Verified** | Run on 25 December 2026 with the result stated. For a command block, the exact text shown was run in the rehearsal. |
| **Untested** | Not run. Treat it as guidance and try it on disposable resources first. |

**Use Git Bash for the command blocks.** The test was run from Git Bash on Windows, in the repository
root. If you change a command, it is no longer verified. Do not paste the blocks into Windows PowerShell
5.1: it does not support `<` redirection, and its `>` rewrites output as text, which corrupts a binary
dump.

## 1. Purpose and recovery scope

Use this runbook to recover the contents of the local `postgres` database, or to prove that a backup is
restorable.

| Scope | Status |
| --- | --- |
| Restore the `postgres` database into an empty database in an isolated container | **Verified** |
| Run the full Supabase stack (Auth, REST, Storage, Realtime, Studio) on a restored database | **Untested** |
| Restore over a database that Supabase has already initialized | **Untested** |
| Restore into a hosted Supabase project | **Untested** |

Only the PostgreSQL database restore was tested. That is not evidence that the whole Supabase stack can
be recovered from this file.

## 2. Backup file details and integrity verification

| Property | Value |
| --- | --- |
| File | `backups/gridreceipt_postgres_20261225_092646.dump` |
| Created | 25 December 2026, 09:26:47 local time (08:26:47 UTC) |
| Format | PostgreSQL custom format (`pg_dump -Fc`), gzip compressed |
| Size | 510,570 bytes |
| SHA-256 | `9846648be9f66747404b3c50798977bfcf090dac02376c8663b6a2227bd3d042` |
| PostgreSQL and `pg_dump` version | 17.12 |
| Image | `public.ecr.aws/supabase/postgres:17.12.0.009` |
| Image digest | `sha256:284152f16ba3f38a86092f53e7b9b7a42a32d01ef9f1f23d430413a1af3b22a5` |
| Source database | `postgres` |
| Source container and volume | Both named `supabase_db_GridReceipt` |

**The file is sensitive and is not encrypted.** It contains email addresses, password hashes and saved
locations. `backups/` is ignored by Git; keep it that way, and store copies somewhere private.

### Check the file (Verified)

```bash
sha256sum backups/gridreceipt_postgres_20261225_092646.dump
stat -c '%s bytes' backups/gridreceipt_postgres_20261225_092646.dump
```

Stop if the hash or size differs from the table. The hash identifies this file only; record a new one for
every new backup.

### List the archive (Verified)

This uses the `pg_restore` program in the running container. It reads the file and does not connect to
any database.

```bash
docker exec -i supabase_db_GridReceipt pg_restore --list \
  < backups/gridreceipt_postgres_20261225_092646.dump
```

The test listed 867 entries. If the original container is unavailable, run the same command in the test
container from section 4.

### Create a new backup (Verified)

`pg_dump` only reads the database. Writing to a `.partial` name first means a failed dump is never
mistaken for a good one. In the rehearsal the new file listed 867 entries and its contents matched the
recorded backup; that extra file was then deleted.

```bash
F=backups/gridreceipt_postgres_$(date +%Y%m%d_%H%M%S).dump
docker exec supabase_db_GridReceipt \
  pg_dump -U supabase_admin -h 127.0.0.1 -d postgres -Fc > "$F.partial" \
  && [ -s "$F.partial" ] && mv "$F.partial" "$F" && sha256sum "$F"
```

## 3. What the backup includes and excludes

### Included

- All 12 non-system schemas in `postgres`: `_realtime`, `auth`, `extensions`, `graphql`,
  `graphql_public`, `pgbouncer`, `public`, `realtime`, `storage`, `supabase_functions`,
  `supabase_migrations` and `vault`.
- Their tables, data, constraints, indexes, functions, triggers, event triggers, row-level security
  policies, ownership and grants.
- Auth users, including password hashes, and the migration history.

At backup time the migration history held three migrations: `20261215211121`, `20261215212748` and
`20261218150000`. `20261219120000_pulsecheck_push` had not been applied locally, so a restored database
does not have the `push_subscriptions` table.

### Excluded

| Not in the backup | Consequence |
| --- | --- |
| PostgreSQL roles and role passwords | Roles must exist before the restore. Passwords must be set separately. |
| Two database-level settings: `app.settings.jwt_secret` and `app.settings.jwt_exp` | They must be set again on the recovered database. Never write their values in this repository. |
| The `_supabase` database | Supabase's internal data, including Analytics, is not recovered. |
| The `storage_vectors` database | Its contents are not recovered. |
| Uploaded Storage files | Only the `storage` tables are included. File contents live in the separate `supabase_storage_GridReceipt` volume. No files were recorded in `storage.objects` at backup time. |
| Edge Functions, `config.jsonc` and environment files | Recover code and configuration from Git, and secrets from wherever you keep them. |

In the original container, the start-up script generated by the Supabase CLI sets the JWT settings and
several role passwords. A new `supabase start` is therefore expected to set them for a new database, but
that was **not tested** as part of recovery.

## 4. Prepare a clean, isolated restore environment

**Verified:** a disposable container on a new volume, with `--network none` and no published ports. It
cannot reach the live database, and is reachable only through `docker exec`.

**Safety rules**

- Never attach the `supabase_db_GridReceipt` volume to the test container.
- Never stop, restart or recreate the `supabase_db_GridReceipt` container for a restore test.
- Never run `supabase db reset`, `docker compose down -v` or any Docker prune command.

### Check that the names are free (Verified)

```bash
docker ps -a --format '{{.Names}}' | grep restore_test
docker volume ls -q | grep restore_test
```

Both should print nothing (`grep` then returns exit code 1, which is expected here).
If either prints a name, find out who owns it before going further.

### Create the container and volume (Verified)

The password is random, used only by this container, and never displayed.

```bash
docker volume create --label purpose=gridreceipt-restore-test gridreceipt_restore_test_data

export POSTGRES_PASSWORD=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
docker run -d --name gridreceipt_restore_test \
  --label purpose=gridreceipt-restore-test \
  --network none --restart no --memory 1g \
  -e POSTGRES_PASSWORD \
  -v gridreceipt_restore_test_data:/var/lib/postgresql/data \
  public.ecr.aws/supabase/postgres:17.12.0.009
unset POSTGRES_PASSWORD
```

### Wait until it is ready (Verified)

The image starts a temporary server while it initializes, so wait for the completion message as well as a
successful connection check.

```bash
for i in $(seq 1 60); do
  docker logs gridreceipt_restore_test 2>&1 | grep -aq 'PostgreSQL init process complete' \
    && docker exec gridreceipt_restore_test pg_isready -q -h 127.0.0.1 \
    && echo ready && break
  sleep 2
done
```

In the rehearsal this took about 30 seconds. If it never prints `ready`, read
`docker logs gridreceipt_restore_test` and do not continue.

### Confirm isolation and version (Verified)

```bash
docker inspect gridreceipt_restore_test --format \
  'net={{.HostConfig.NetworkMode}} volumes={{range .Mounts}}{{.Name}} {{end}}'
docker exec gridreceipt_restore_test \
  psql -U supabase_admin -h 127.0.0.1 -d postgres -At -c 'select version()'
```

Expect `net=none`, only `gridreceipt_restore_test_data`, and PostgreSQL 17.12.

## 5. Required Supabase role preparation

The archive refers to roles but does not create them. A fresh container from the tested image had every
role the archive needs except two:

- `supabase_functions_admin`
- `supabase_realtime_admin`

**Verified** with `public.ecr.aws/supabase/postgres:17.12.0.009` only. The attributes were read from the
original database. No passwords are set here. Run this in the **test container**, never in the live one:

```bash
docker exec -i gridreceipt_restore_test \
  psql -U supabase_admin -h 127.0.0.1 -d postgres -v ON_ERROR_STOP=1 <<'SQL'
create role supabase_functions_admin nosuperuser noinherit createrole nocreatedb login noreplication;
create role supabase_realtime_admin nosuperuser noinherit nocreaterole nocreatedb nologin noreplication;
grant supabase_functions_admin to postgres;
grant authenticated to supabase_realtime_admin;
grant anon to supabase_realtime_admin;
grant service_role to supabase_realtime_admin;
alter role supabase_functions_admin set search_path to supabase_functions;
alter role supabase_realtime_admin set search_path to public, extensions, realtime;
SQL
```

**This SQL is not guaranteed to be sufficient for other Supabase versions.** Another image may already
have these roles, lack different ones, or need different attributes. For any other image or backup,
compare the roles the archive uses with the roles that exist (**Verified** with this image and backup):

```bash
# Roles the archive refers to
docker exec -i gridreceipt_restore_test pg_restore -f - \
  < backups/gridreceipt_postgres_20261225_092646.dump \
  | grep -oE '(OWNER TO|^GRANT .* TO|FOR ROLE|^CREATE POLICY .* TO|AUTHORIZATION) "?[a-z_]+"?' \
  | awk '{print $NF}' | sort -u

# Roles that exist in the test container
docker exec gridreceipt_restore_test psql -U supabase_admin -h 127.0.0.1 -d postgres -At \
  -c "select rolname from pg_roles where rolname !~ '^pg_' order by 1"
```

The first command is a text search, so treat its output as a guide. The restore log is the final check.

## 6. Restore procedure and required privileges

**Privileges.** Restore as `supabase_admin`, which is a superuser in this image. The archive sets
ownership for several roles and creates event triggers, which need superuser rights. In this image
`postgres` is not the role to use; restoring as `postgres` was not tested.

**Target.** Use a new, empty database created from `template0`. The image's own `postgres` database
already contains Supabase objects that would conflict.

### Create the empty database (Verified)

```bash
docker exec gridreceipt_restore_test \
  createdb -U supabase_admin -h 127.0.0.1 -T template0 -O postgres gridreceipt_restored
```

### Restore (Verified)

The log is kept in the Git-ignored `backups/` folder. The rehearsal's restore took about 40 seconds.

```bash
docker exec -i gridreceipt_restore_test \
  pg_restore -U supabase_admin -h 127.0.0.1 -d gridreceipt_restored --verbose \
  < backups/gridreceipt_postgres_20261225_092646.dump \
  > backups/restore_test.log 2>&1
echo "pg_restore exit=$?"
grep -nEi 'error|warning' backups/restore_test.log
```

**Verified result:** `pg_restore exit=0`, with no errors or warnings in either run. The final `grep` prints
nothing when the log is clean, and returns exit code 1 itself; that is not a restore failure.

Do not add `--clean`, `--no-owner` or `--no-privileges` to get past an error. `--clean` drops objects, and
the other two hide missing roles and lose ownership or grants. If anything is reported, find the cause,
discard the test database and start again from an empty one.

## 7. Post-restore verification

All checks run against the test container.

### Row counts (Verified)

```bash
docker exec -i gridreceipt_restore_test \
  psql -U supabase_admin -h 127.0.0.1 -d gridreceipt_restored -At <<'SQL'
select 'users=' || count(*) from auth.users;
select 'profiles=' || count(*) from public.profiles;
select 'areas=' || count(*) from public.areas;
select 'prompts=' || count(*) from public.pulsecheck_prompts;
select 'assignments=' || count(*) from public.pulsecheck_assignments;
select 'responses=' || count(*) from public.pulsecheck_responses;
select 'locations=' || count(*) from public.user_locations;
select 'migrations=' || count(*) from supabase_migrations.schema_migrations;
SQL
```

| Table | Original | Restored in the test |
| --- | --- | --- |
| `auth.users` | 2 | 2 |
| `public.profiles` | 2 | 2 |
| `public.areas` | 3 | 3 |
| `public.pulsecheck_prompts` | 2 | 2 |
| `public.pulsecheck_assignments` | 4 | 4 |
| `public.pulsecheck_responses` | 4 | 4 |
| `public.user_locations` | 2 | 2 |
| `supabase_migrations.schema_migrations` | 3 | 3 |

`public.business_impact`, `public.electricity_events` and `public.expenses` were empty in both. These
numbers apply to this backup only.

### Full content comparison (Verified)

This is the strongest check. It converts the backup and a new dump of the restored database to SQL text,
then compares them. The output contains user data, so it is never written to disk here.

```bash
norm() { grep -avE '^\\(un)?restrict |^-- (Dumped|Started|Completed)'; }
diff \
  <(docker exec -i gridreceipt_restore_test pg_restore -f - \
      < backups/gridreceipt_postgres_20261225_092646.dump | norm) \
  <(docker exec gridreceipt_restore_test sh -c \
      'pg_dump -U supabase_admin -h 127.0.0.1 -d gridreceipt_restored -Fc | pg_restore -f -' | norm) \
  > /dev/null && echo IDENTICAL || echo DIFFERENT
```

**Verified result:** no differing lines across 11,569 lines, excluding dump header lines. If both commands
fail they can also compare as equal, so confirm that each one produces output, for example by piping it to
`wc -l`.

### Structure (Verified)

```bash
docker exec -i gridreceipt_restore_test \
  psql -U supabase_admin -h 127.0.0.1 -d gridreceipt_restored -At <<'SQL'
select 'schemas=' || count(*) from pg_namespace
  where nspname !~ '^pg_' and nspname <> 'information_schema';
select 'public tables=' || count(*) from pg_tables where schemaname = 'public';
select 'public constraints=' || count(*) from pg_constraint
  where connamespace = 'public'::regnamespace;
select 'public indexes=' || count(*) from pg_indexes where schemaname = 'public';
select 'public policies=' || count(*) from pg_policies where schemaname = 'public';
select 'invalid indexes=' || count(*) from pg_index where not indisvalid;
select 'not validated: ' || conrelid::regclass || ' ' || conname
  from pg_constraint where not convalidated;
SQL
```

| Check | Verified result |
| --- | --- |
| Schemas | 12 |
| Tables in `public` | 9 |
| Constraints in `public` | 63, definitions identical to the original |
| Indexes in `public` | 29, definitions identical to the original |
| Access policies in `public` | 16 |
| Invalid indexes | 0 |
| Constraints not validated | 1: `messages_payload_exclusive` on `realtime.messages`, also present in the original |

In the first restore test, table, constraint, function, trigger and policy counts, and the `public`
constraint and index definitions, were also compared with the original and matched. The block above does
not make that comparison by itself.

### Row-level security (Verified)

This acts as one restored user inside a read-only transaction.

```bash
docker exec -i gridreceipt_restore_test \
  psql -U supabase_admin -h 127.0.0.1 -d gridreceipt_restored -At <<'SQL'
begin read only;
select set_config('request.jwt.claims',
  json_build_object('sub', id, 'role', 'authenticated')::text, true) is not null
  from auth.users order by id limit 1;
set local role authenticated;
select 'visible profiles=' || count(*) from public.profiles;
select 'visible locations=' || count(*) from public.user_locations;
rollback;
SQL
```

**Verified result:** one profile and one location visible, out of two of each. This was a spot check for
one user on two tables, not a full access-control test.

## 8. Known limitations and recovery caveats

- **Full stack recovery is untested.** No Supabase service has been started against a restored database.
- **Restoring over an initialized Supabase database is untested.** A database created by `supabase start`
  already contains many of the same objects, so expect conflicts. The verified procedure used an empty
  database with a different name.
- **Moving a restored database into service is untested.** Supabase expects a database named `postgres`.
  Plan and rehearse that step on disposable resources, and take a new backup of whatever is there first.
- **Role passwords and the two JWT settings need separate handling.** See section 3.
- **Vault secrets need care.** The vault held no secrets at backup time. If secrets are added later, they
  are encrypted with a key that is not in the dump, so recovering them is untested.
- **The role SQL is specific to the tested image.** See section 5.
- **Other PostgreSQL versions are untested.** Use 17.12 with the image above where possible.
- **The backup is a point in time.** Anything written after 08:26:47 UTC on 25 December 2026 is not in it.
- **A backup on the same computer is not enough.** Keep a private copy on separate storage.
- **`supabase db reset` erases local data.** The README mentions it for running database tests. Take a new
  backup before using it.

## 9. Clean up disposable test resources

Remove only the test container and its volume. First confirm that both are yours (**Verified**):

```bash
docker inspect gridreceipt_restore_test --format \
  '{{.Name}} label={{index .Config.Labels "purpose"}} volumes={{range .Mounts}}{{.Name}} {{end}}'
docker volume inspect gridreceipt_restore_test_data --format \
  '{{.Name}} label={{index .Labels "purpose"}}'
docker ps -a --filter volume=gridreceipt_restore_test_data --format '{{.Names}}'
```

Continue only if both labels are `gridreceipt-restore-test`, the container's only volume is
`gridreceipt_restore_test_data`, and `gridreceipt_restore_test` is the only container using it. Otherwise
leave everything in place and ask.

Then remove those two resources by name (**Verified**). This permanently deletes the restored copy:

```bash
docker stop gridreceipt_restore_test \
  && docker rm gridreceipt_restore_test \
  && docker volume rm gridreceipt_restore_test_data
rm -f backups/restore_test.log
```

Never use `docker system prune`, `docker volume prune` or `docker compose down -v` for this.

Finally, confirm that the original is unaffected (**Verified**):

```bash
docker inspect supabase_db_GridReceipt --format \
  '{{.State.Status}}/{{.State.Health.Status}} started={{.State.StartedAt}} volume={{range .Mounts}}{{.Name}}{{end}}'
sha256sum backups/gridreceipt_postgres_20261225_092646.dump
```

In both runs, the original container kept the same ID, start time and volume, and the backup's hash was
unchanged.

## 10. Recovery checklist

### Before

- [ ] Decide whether this is a restore test or a real recovery. A real recovery includes untested steps (section 8).
- [ ] If the current database is readable, take a new backup of it first.
- [ ] Check the backup's SHA-256 and size, and list its contents.
- [ ] Confirm the image version. If it is not `17.12.0.009`, recheck the roles.
- [ ] Record the original container's ID, start time and volume.
- [ ] Confirm the test container and volume names are free.

### Restore

- [ ] Create a new volume and an isolated container with `--network none`.
- [ ] Confirm the live volume is not attached to it.
- [ ] Create the missing roles in the test container only.
- [ ] Create an empty database from `template0`.
- [ ] Run `pg_restore` as `supabase_admin` and keep the log.
- [ ] Confirm exit code 0 and account for every warning or error.

### Verify

- [ ] Compare row counts with the source.
- [ ] Compare a new dump of the restored database with the backup.
- [ ] Check schemas, constraints, indexes and policies.
- [ ] Check row-level security as a restored user.
- [ ] Record the date, image version, results and any differences.

### After

- [ ] Remove only the labelled test container and volume.
- [ ] Confirm the original container, its volume and the backup hash are unchanged.
- [ ] Confirm that no backup or log file is tracked by Git.
- [ ] For a real recovery, separately deal with role passwords, JWT settings, Storage files, `_supabase`, `storage_vectors` and any migrations not yet applied.
- [ ] Update this runbook with anything that differed.
