#!/usr/bin/env bash
# Consistent SQLite snapshot of the UPG Monitor database, keeping the last KEEP_DAYS days.
# Run by upgsuptime-backup.timer; safe to run by hand: sudo -u upg upgsuptime-backup
set -euo pipefail

DB="${DB:-/var/lib/upgsuptime/uptime.db}"
DEST="${DEST:-/var/backups/upgsuptime}"
KEEP_DAYS="${KEEP_DAYS:-14}"

if [ ! -f "$DB" ]; then
  echo "No database at $DB yet" >&2
  [ "${REQUIRE_DATABASE:-0}" != 1 ] || exit 1
  exit 0
fi
mkdir -p "$DEST"
# Unique temporary file prevents collisions with the daily timer or another backup.
# Publish only a complete, verified archive.
umask 077
out=$(mktemp "$DEST/uptime-$(date -u +%Y%m%d-%H%M%S)-XXXXXX.db")
trap 'rm -f "$out" "$out.gz.tmp"' EXIT
# .backup is safe while the app is writing (unlike cp).
sqlite3 "$DB" ".backup '$out'"
[ "$(sqlite3 "$out" 'PRAGMA quick_check;')" = "ok" ]
gzip -c "$out" > "$out.gz.tmp"
gzip -t "$out.gz.tmp"
mv "$out.gz.tmp" "$out.gz"
find "$DEST" -name 'uptime-*.db.gz' -mtime +"$KEEP_DAYS" -delete
echo "Backup written: $out.gz"
