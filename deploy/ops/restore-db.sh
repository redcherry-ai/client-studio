#!/bin/sh
# Restore a database backup made by the ops worker into a Supabase project whose schema
# is already in place (`supabase db push` of this repository's migrations).
#
#   deploy/ops/restore-db.sh <backup.dump.age> <age-identity-file> <target-database-url>
#
# Loads the data of the application schemas (public, private) and the login schema (auth)
# with triggers and foreign-key checks suspended (session_replication_role = replica, as in
# Supabase's own restore guide), replacing whatever rows the migrations created. Storage
# objects are restored separately by workers/restore-files.ts. Needs pg_restore/psql 17 and age.
set -eu
[ $# -eq 3 ] || { echo "usage: $0 <backup.dump.age> <age-identity-file> <target-database-url>" >&2; exit 2; }
backup=$1; identity=$2; target=$3
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT

age --decrypt --identity "$identity" --output "$work/backup.dump" "$backup"

# Table data from public, private and auth only; never migration bookkeeping.
pg_restore --list "$work/backup.dump" \
  | grep -E '^[0-9]+; [0-9]+ [0-9]+ (TABLE DATA|SEQUENCE SET) (public|private|auth) ' \
  | grep -v -E ' (TABLE DATA|SEQUENCE SET) auth schema_migrations ' > "$work/items.list"
pg_restore --data-only --no-owner --use-list "$work/items.list" --file "$work/data.sql" "$work/backup.dump"

tables=$(grep ' TABLE DATA ' "$work/items.list" | awk '{print "\"" $6 "\".\"" $7 "\""}' | paste -sd, -)
echo "Restoring $(grep -c ' TABLE DATA ' "$work/items.list") tables…"
psql "$target" -v ON_ERROR_STOP=1 --single-transaction --quiet --output=/dev/null \
  -c 'SET session_replication_role = replica' \
  -c "TRUNCATE $tables" \
  -f "$work/data.sql"
echo "Database restore complete. Now restore the files with workers/restore-files.ts."
