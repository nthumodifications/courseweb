#!/usr/bin/env bash
# PR check for Supabase migrations: names, immutability, transaction control.
#   check-migrations.sh <base-sha> <head-sha>
set -euo pipefail
DIR=packages/database/migrations
base=$(git merge-base "$1" "$2")
bad=0
fail() {
  echo "::error::$1"
  bad=1
}

while IFS=$'\t' read -r status path; do
  [[ "$path" == *.sql ]] || continue
  name=$(basename "$path")
  if [ "$status" != "A" ]; then
    fail "$name is already on main. Add a new migration instead of changing it."
    continue
  fi
  [[ "$path" == "$DIR/$name" && "$name" =~ ^[0-9]{8}_[0-9]{6}_[a-z0-9_]+\.sql$ ]] ||
    fail "$path must be named YYYYMMDD_HHMMSS_lower_snake.sql, directly in $DIR."
  # The runner wraps each file in a transaction, and these would break out of
  # it. Lines inside $$ ... $$ are skipped: plpgsql bodies close with "end;".
  if git show "$2:$path" |
    awk '{ n = gsub(/\$[A-Za-z_]*\$/, "&"); if (!inside && n == 0) print; if (n % 2) inside = !inside }' |
    grep -iE '^[[:space:]]*(begin|commit|rollback|start transaction|end)([[:space:]]+(transaction|work))?[[:space:]]*;|index[[:space:]]+concurrently|^[[:space:]]*\\' >/dev/null; then
    fail "$name must not use BEGIN/COMMIT, CREATE INDEX CONCURRENTLY or psql commands."
  fi
done < <(git diff --no-renames --name-status "$base" "$2" -- "$DIR")
[ "$bad" = 0 ] && echo "Supabase migrations OK."
exit "$bad"
