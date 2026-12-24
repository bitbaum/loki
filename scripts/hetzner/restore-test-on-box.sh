#!/usr/bin/env bash
# restore-test-on-box.sh — is last night's backup of Loki really a backup?
#
# Runs ON the box as root (the "Restore test" workflow pipes it over ssh).
# Restores the newest dump into a scratch database of its own, reads the tables
# the app cannot live without, and drops the scratch database again whatever
# happened. The live database is never opened, and no dump is changed
# (redesign PRD R19.5).
#
# The log is public: it says yes or no and how long it took, never a count or
# a value from a row.
set -euo pipefail
export LC_ALL=C

# The nightly job moved to /var/backups/pg on 2026-12-06; install-backups.sh still
# makes the other one. The newest copy in either is the one that counts.
BACKUPS="${BACKUPS:-/var/backups/pg /opt/backups/pg}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-30}"
PG_DATA="${PG_DATA:-/var/lib/postgresql}"
# Nothing but this script makes a database with this prefix, and it drops only
# the one it made.
SCRATCH="loki_restore_test_$(date +%Y%m%d%H%M%S)_$$"
# The script itself arrives on standard input, so no command may read it.
as_pg() { sudo -u postgres "$@" < /dev/null; }

# loki-<date>-<time>.dump: the digit keeps other databases' names out.
# shellcheck disable=SC2086 # two folders, on purpose
dump="$({ find $BACKUPS -type f -name 'loki[-_.][0-9]*.dump' -printf '%T@ %p\n' 2> /dev/null || true; } | sort -rn | head -n 1 | cut -d' ' -f2-)"
[ -n "$dump" ] || { echo "FAIL: there is no backup of Loki"; exit 1; }
age_hours=$(( ($(date +%s) - $(stat -c %Y "$dump")) / 3600 ))
echo "newest backup: ${age_hours} h old"
[ "$age_hours" -le "$MAX_AGE_HOURS" ] || { echo "FAIL: it is older than ${MAX_AGE_HOURS} h"; exit 1; }

# A full disk would take the live database down: three times the dump must fit.
need_kb=$(( $(stat -c %s "$dump") / 1024 * 3 ))
free_kb="$(df -Pk "$PG_DATA" | awk 'NR==2 {print $4}')"
[ "$free_kb" -gt "$need_kb" ] || { echo "FAIL: not enough free disk to try it safely"; exit 1; }

trap 'as_pg dropdb --if-exists "$SCRATCH" && echo "scratch database dropped"' EXIT
started="$(date +%s)"
as_pg createdb "$SCRATCH"
# A failed COPY quotes the row it stopped at, and this log is public.
nice -n 15 sudo -u postgres pg_restore --no-owner --no-acl --exit-on-error -d "$SCRATCH" < "$dump" 2> /dev/null ||
  { echo "FAIL: the backup does not restore"; exit 1; }
echo "restored in $(( $(date +%s) - started )) s"

for table in users user_projects orchestration_runs site_feedback _deploy_schema_history; do
  found="$(as_pg psql -d "$SCRATCH" -At -v ON_ERROR_STOP=1 -c "SELECT EXISTS (SELECT 1 FROM public.\"$table\")")"
  [ "$found" = t ] || { echo "FAIL: $table is empty after the restore"; exit 1; }
  echo "ok $table"
done
echo "PASS: the backup restores and holds Loki's data"
