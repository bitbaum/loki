#!/usr/bin/env bash
# Two backup trims the owner approved on 2026-12-23. Piped to `bash -s` as root
# from .github/workflows/disk-cleanup.yml (what=backups).
#
#   trim-backups.sh plan   print what would go and what is held back; change nothing
#
# THE REPO IS PUBLIC and run logs are too: file names, sizes and ages only.
set -uo pipefail
OLD="${OLD_DIR:-/opt/backups/nightly}"
NOW="${NOW_DIR:-/var/backups/pg}"
PROG="${PROG:-/usr/local/sbin/pg-backup.sh}"

# A dump's database: its file name without the date stamp and the extension.
db_of() { sed -E 's#.*/##; s/\.(dump|sql|gz|zst|custom|pgdump)//g; s/[-_.]?[0-9]{4}-?[0-9]{2}-?[0-9]{2}([-T_]?[0-9]{4,6})?Z?//g'; }

echo "=== how the job decides what to keep ==="
grep -nE 'KEEP|mtime|-delete|forget' "$PROG" | grep -viE 'password|token' | cut -c1-200
echo "=== old folder: nights ==="
du -sh "$OLD"/* 2>/dev/null
echo "=== databases in the old folder ==="
find "$OLD" -type f | db_of | sort | uniq -c
echo "=== databases in tonight's copies ==="
find "$NOW" -type f -mtime -1 | db_of | sort | uniq -c
echo "=== in the old folder, not in tonight's copies ==="
comm -23 <(find "$OLD" -type f | db_of | sort -u) <(find "$NOW" -type f -mtime -1 | db_of | sort -u)
echo "trim-backups: plan only, nothing changed"
