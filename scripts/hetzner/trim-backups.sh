#!/usr/bin/env bash
# Two backup trims the owner approved on 2026-12-23. Piped to `bash -s` as root
# from .github/workflows/disk-cleanup.yml (what=backups).
#
#   trim-backups.sh plan    print what would go and what is held back; change nothing
#   trim-backups.sh apply   1. delete the four nights the retired cron job left
#                              behind (3-6 December), if every database in them is
#                              in tonight's copies too
#                           2. keep two nights on the box instead of four; the
#                              off-box store keeps the history
#
# apply does nothing unless tonight's copies exist and the off-box store holds a
# snapshot from the last 30 hours.
#
# THE REPO IS PUBLIC and run logs are too: file names, sizes and ages only.
set -uo pipefail
export LC_ALL=C
MODE="${1:-plan}"
case "$MODE" in plan|apply) ;; *) echo "usage: trim-backups.sh plan|apply" >&2; exit 2 ;; esac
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
missing="$(comm -23 <(find "$OLD" -type f 2>/dev/null | db_of | sort -u) <(find "$NOW" -type f -size +0 -mtime -1 | db_of | sort -u))"
echo "=== in the old folder, not in tonight's copies ==="
echo "${missing:-none}"
[ "$MODE" = plan ] && { echo "trim-backups: plan only, nothing changed"; exit 0; }

tonight="$(find "$NOW" -type f -name '*.dump' -size +0 -mtime -1 | wc -l)"
[ "$tonight" -ge 20 ] || { echo "STOP: only $tonight dumps from the last day; nothing deleted" >&2; exit 1; }
RENV="${RESTIC_ENV:-/etc/restic/restic.env}"
[ -f "$RENV" ] || { echo "STOP: no off-box settings; nothing deleted" >&2; exit 1; }
last="$(set -a; . "$RENV"; set +a; timeout 60 restic snapshots --no-lock --json 2>/dev/null | jq -r 'map(.time) | max // empty' | cut -c1-19)"
age=$(( ($(date +%s) - $(date -d "${last:-1970-01-01}" +%s)) / 3600 ))
[ "$age" -le 30 ] || { echo "STOP: no off-box snapshot from the last 30 h; nothing deleted" >&2; exit 1; }
echo "off-box snapshot: ${age} h old; dumps from the last day: $tonight"
df -h / | tail -1

if [ -n "$missing" ]; then
  echo "KEPT the old folder: it holds the databases named above, which tonight's copies lack"
else
  for night in 2026-12-03 2026-12-04 2026-12-05 2026-12-06; do
    [ -d "$OLD/$night" ] && rm -rf -- "${OLD:?}/$night" && echo "deleted $OLD/$night"
  done
fi

# The job's own rule is "delete what is more than KEEP_DAYS whole days old",
# read from its environment; 1 leaves tonight's and last night's.
D="${DROPIN_DIR:-/etc/systemd/system/pg-backup.service.d}"
mkdir -p "$D"
printf '# Owner, 2026-12-23: two nights on the box; the off-box store keeps the history.\n[Service]\nEnvironment=KEEP_DAYS=1\n' > "$D/keep-two-nights.conf"
systemctl daemon-reload
echo "job setting: $(systemctl show pg-backup.service -p Environment --value)"
find "$NOW" -type f \( -name '*.dump' -o -name '*.sql.gz' \) -mtime +1 -delete
echo "nights left on the box: $(find "$NOW" -type f -printf '%TY-%Tm-%Td\n' | sort | uniq -c | awk '{printf "%s=%s ", $2, $1}')"
df -h / | tail -1
echo "trim-backups: done"
