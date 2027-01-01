#!/usr/bin/env bash
# Runs the SQL tests against a throwaway local Postgres, then deletes it.
set -euo pipefail
export LC_ALL=C  # Postgres on macOS refuses to start without a valid locale
cd "$(dirname "$0")"
dir=$(mktemp -d)
cleanup() { pg_ctl -D "$dir/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$dir"; }
trap cleanup EXIT
initdb --locale=C -E UTF8 -D "$dir/data" -U postgres -A trust >/dev/null
pg_ctl -D "$dir/data" -o "-c listen_addresses='' -k $dir" -w start >/dev/null
for test in *.test.sql; do
  db="t_$(basename "$test" .test.sql)"
  createdb -h "$dir" -U postgres "$db"
  psql -h "$dir" -U postgres -d "$db" -v ON_ERROR_STOP=1 -q -f "$test"
done
