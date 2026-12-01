#!/usr/bin/env bash
# Apply pending Supabase migrations in filename order. Each file runs in one
# transaction together with its ledger row, so it is applied fully or not at all.
#
#   SUPABASE_DB_URL=postgres://... migrate.sh
set -euo pipefail
export LC_ALL=C

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL is not set}"
DIR="${MIGRATIONS_DIR:-$(cd "$(dirname "$0")/.." && pwd)/migrations}"
# A migration waiting for a lock must give up rather than queue up live traffic.
export PGOPTIONS="-c lock_timeout=15s -c client_min_messages=warning" PGCONNECT_TIMEOUT=20

db() { psql "$SUPABASE_DB_URL" --no-psqlrc --quiet -v ON_ERROR_STOP=1 "$@"; }

# Applied by hand before this runner existed. Recorded only when the ledger is
# first created; never add to this list.
db --single-transaction <<'SQL'
select pg_advisory_xact_lock(7241163) \g /dev/null
create schema if not exists private_migrations;
revoke all on schema private_migrations from public;
select to_regclass('private_migrations.applied') is null as fresh \gset
\if :fresh
create table private_migrations.applied (
  name text primary key,
  checksum text,
  applied_at timestamptz not null default now()
);
insert into private_migrations.applied (name) values
  ('20260910_120000_add_alert_announcement_fields.sql'),
  ('20260910_120000_create_recruitment.sql'),
  ('20261021_120000_create_course_changes.sql');
\endif
SQL

applied=0
for file in "$DIR"/*.sql; do
  name=$(basename "$file")
  [[ "$name" =~ ^[0-9]{8}_[0-9]{6}_[a-z0-9_]+\.sql$ ]] || {
    echo "::error::Bad migration name: $name"
    exit 1
  }
  sum=$(sha256sum "$file" | cut -d' ' -f1)
  row=$(db -At -c "select coalesce(checksum, 'baseline') from private_migrations.applied where name = '$name'")
  if [ -z "$row" ]; then
    echo "Applying $name"
    # The ledger row goes first: a second runner blocks on it, then fails on
    # the primary key, so no file can run twice.
    db --single-transaction \
      -c "insert into private_migrations.applied (name, checksum) values ('$name', '$sum')" \
      -f "$file" || {
      echo "::error::$name failed and was rolled back."
      exit 1
    }
    applied=$((applied + 1))
  elif [ "$row" != "baseline" ] && [ "$row" != "$sum" ]; then
    echo "::error::$name was edited after it was applied. Add a new migration instead."
    exit 1
  fi
done
echo "$applied migration(s) applied."
