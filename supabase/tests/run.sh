#!/bin/sh
# SQL tests: a throwaway postgres:15 container, a stub of Supabase's auth schema and roles, every migration in
# order, then each tests/*_test.sql. Nothing touches production. Needs Docker.
# Usage: supabase/tests/run.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
name="mh-sql-test-$$"
docker run -d --rm --name "$name" -e POSTGRES_PASSWORD=test postgres:15 >/dev/null
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
i=0
until docker exec "$name" pg_isready -U postgres -q 2>/dev/null && docker exec "$name" psql -U postgres -qc 'select 1' >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -gt 60 ] && { echo 'postgres did not start' >&2; exit 1; }; sleep 1
done
run() { docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -q -X "$@"; }
run < "$here/stub.sql"
for f in "$here"/../migrations/*.sql; do run < "$f" || { echo "migration failed: $(basename "$f")" >&2; exit 1; }; done
fail=0
for t in "$here"/*_test.sql; do
  echo "== $(basename "$t")"
  run < "$t" || fail=1
done
[ "$fail" = 0 ] && echo 'all SQL tests passed' || { echo 'SQL tests failed' >&2; exit 1; }
