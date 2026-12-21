#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
workdir=$(mktemp -d)
trap 'rm -rf "$workdir"' EXIT
export DB="$workdir/uptime.db" DEST="$workdir/backups" REQUIRE_DATABASE=1
if bash "$script_dir/backup.sh"; then
  echo 'Missing database should fail for a deploy' >&2; exit 1
fi
printf 'not a database' > "$DB"
if bash "$script_dir/backup.sh"; then
  echo 'Invalid database should fail' >&2; exit 1
fi
[ -z "$(find "$DEST" -type f -print)" ]
rm "$DB"
sqlite3 "$DB" 'CREATE TABLE checks (id INTEGER PRIMARY KEY); INSERT INTO checks VALUES (42);'
bash "$script_dir/backup.sh"
bash "$script_dir/backup.sh"
shopt -s nullglob
archives=("$DEST"/*.db.gz)
[ "${#archives[@]}" = 2 ]
for archive in "${archives[@]}"; do
  gzip -t "$archive"
  gzip -dc "$archive" > "$workdir/restored.db"
  [ "$(sqlite3 "$workdir/restored.db" 'SELECT id FROM checks;')" = 42 ]
done
[ "$(find "$DEST" -type f | wc -l)" -eq 2 ]
echo 'Backup regression tests passed'
