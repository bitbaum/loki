#!/usr/bin/env bash
# install-hetzner-crons.sh — install the scheduled-job timers on the Hetzner box.
#
# The box (loki.orangecat.ch, systemd loki-app on 127.0.0.1:4002)
# runs the /api/crons/* janitors + email canary via systemd timers. Schedules are in UTC
# (the box is Etc/UTC).
#
# Idempotent — safe to re-run after a box rebuild or schedule change, and the
# deploy (scripts/deploy-hetzner.sh) DOES re-run it on every ship, so a job
# added to SCHED below gets its timer from the merge that adds it. It used to
# wait for someone to run this by hand: the 19:00 evening proposal shipped on
# 2026-10-10 and had no timer on the box until then.
#
# Usage: bash scripts/install-hetzner-crons.sh

set -euo pipefail

. "$(dirname "${BASH_SOURCE[0]}")/hetzner/_box-env.sh"   # SSOT: HETZNER_IP, BOX_ROOT, BOX_UBUNTU
HOST="$BOX_ROOT"

ssh -o BatchMode=yes "$HOST" 'bash -s' <<'REMOTE'
set -euo pipefail

# Runner: reads CRON_SECRET from the app .env and calls the local app. The
# secret never leaves the box and isn't duplicated into the unit files.
# Written beside and moved into place: the deploy now re-runs this installer on
# every ship, and a timer can be mid-run when it does. Truncating a script bash
# is still reading corrupts that run; a rename leaves it on the old inode.
cat > /opt/loki/fc-cron.sh.new <<'SH'
#!/usr/bin/env bash
set -euo pipefail
ENV_FILE=/opt/loki/app/.env
SECRET="$(grep -m1 '^CRON_SECRET=' "$ENV_FILE" | sed 's/^CRON_SECRET=//; s/^"//; s/"$//' | tr -d '\r')"
NAME="$1"
# Log the RESPONSE BODY, not just the status. These janitors report what they
# actually did in their JSON — how many runs they closed, why they skipped, and
# for frontier-digest the per-judge scores behind every rejected proposal. This
# used to be `-o /dev/null`, so the only trace of a nightly job was
# "HTTP 200" and four completely different outcomes (did nothing / drafted
# nothing / everything rejected / crashed inside a caught block) were
# indistinguishable in the journal. The frontier loop surfaced no proposal for
# two months and nobody could say which of those it was.
#
# Truncated so a chatty job can't flood the journal, and the status line is kept
# on its own line so existing log greps still match.
#
# --fail-with-body, not -f: plain -f throws the body away on an HTTP error,
# which would leave the FAILING case — the one worth reading — as silent as it
# is today. This keeps curl's non-zero exit (so systemd still marks the unit
# failed) AND the error body. The `|| rc=$?` is what lets the body reach the
# journal before the script exits with that code; `set -e` would otherwise skip
# the echo on exactly the runs that need it.
BODY_FILE="$(mktemp)"
trap 'rm -f "$BODY_FILE"' EXIT
rc=0
# loki-app.service documents a real window on every deploy restart where
# :4002 is "bound but refusing" (SIGTERM stops answering, then sits refused
# until SIGKILL frees the port for the new process — measured up to ~13s).
# Any *:15/*:30/*:45 cron tick that lands inside that window used to fail the
# whole oneshot outright and page the operator for an outage that resolved
# itself before the next tick. Retry ONLY curl's connection-refused (exit 7,
# the exact signature of that window) a few times with a short sleep; a real
# HTTP error status still fails on the first try, same as before.
RETRY_ATTEMPTS=5
RETRY_SLEEP_SECS=4
# The other half of the same window: the request was ACCEPTED, then the old
# process was stopped under it, so curl reads an empty reply (52), a reset
# (56) or nothing until its timeout (28). sync-package-updates paged on 13 Nov
# with "Empty reply from server" while four deploys landed in 50 minutes, and
# the 120 s timeouts that paged for every job on 12 Nov have the same shape.
#
# Only when loki-app.service really restarted after this run began (its start
# time moved) is the job run again, on the new process. A job that sends
# or starts something exactly once is not repeated: a request cut off
# mid-handler may already have done it, so it fails as before and a person
# looks. Every other job here converges, so a second run is the same as one.
#
# The restart lands AFTER the cut, not before it: a reset (56) or empty reply
# (52) is the old process going down, and the new one only starts once that
# stop finishes (SIGKILL up to ~13 s later). Checking the start time the
# instant curl fails therefore saw no restart, and sync-package-updates still
# paged on 15 Nov with "Connection reset by peer" on a deploy. So wait up to
# RESTART_WAIT_SECS for the start time to move before deciding.
#
# One release can restart the app several times in a row: the ship, its
# rollback, and the same commit shipped again by the forge. On 25 Dec the
# rerun was cut off as well (52 twice) and the job paged. So each cut gets a
# rerun, up to MAX_RERUNS, and each one needs a restart of its own: a job that
# is cut with the app still up fails at once, and one that keeps taking the
# app down with it still fails.
ONCE_ONLY=" send-digest-emails email-canary autopilot-night autopilot-plan propose-checkins review-chats "
RESTART_WAIT_SECS=60
RESTART_POLL_SECS=2
MAX_RERUNS=3
app_started() { systemctl show -p ActiveEnterTimestampMonotonic --value loki-app.service 2>/dev/null || echo 0; }
app_restarted_since() { # $1 = start time when the run began; waits for a restart to land
  local waited=0
  while :; do
    [ "$(app_started)" != "$1" ] && return 0
    awk -v w="$waited" -v max="$RESTART_WAIT_SECS" 'BEGIN { exit !(w < max) }' || return 1
    sleep "$RESTART_POLL_SECS"
    waited=$(awk -v w="$waited" -v p="$RESTART_POLL_SECS" 'BEGIN { print w + p }')
  done
}
APP_STARTED="$(app_started)"
reruns=0
attempt=1
while :; do
  curl --fail-with-body -sS -m 120 "http://127.0.0.1:4002/api/crons/${NAME}" \
    -H "Authorization: Bearer ${SECRET}" \
    -o "$BODY_FILE" -w "fc-cron ${NAME}: HTTP %{http_code}\n" && { rc=0; break; } || rc=$?
  if [ "$rc" -eq 7 ] && [ "$attempt" -lt "$RETRY_ATTEMPTS" ]; then
    sleep "$RETRY_SLEEP_SECS"
    attempt=$((attempt + 1))
    continue
  fi
  if { [ "$rc" -eq 52 ] || [ "$rc" -eq 56 ] || [ "$rc" -eq 28 ]; } && [ "$reruns" -lt "$MAX_RERUNS" ] &&
    [[ "$ONCE_ONLY" != *" ${NAME} "* ]] && app_restarted_since "$APP_STARTED"; then
    reruns=$((reruns + 1))
    echo "fc-cron ${NAME}: loki-app restarted during this run (curl exit $rc); running it once more on the new process ($reruns/$MAX_RERUNS)"
    APP_STARTED="$(app_started)"
    attempt=1
    sleep "$RETRY_SLEEP_SECS"
    continue
  fi
  break
done
echo "fc-cron ${NAME}: $(head -c 2000 "$BODY_FILE" | tr -d '\n')"
exit "$rc"
SH
chmod +x /opt/loki/fc-cron.sh.new
mv -f /opt/loki/fc-cron.sh.new /opt/loki/fc-cron.sh

cat > /etc/systemd/system/fc-cron@.service <<'SVC'
[Unit]
Description=Loki scheduled job %i
After=network-online.target loki-app.service
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/opt/loki/fc-cron.sh %i
SVC

# Times are "HH:MM" (daily), "*:MM" (hourly), or "Ddd HH:MM" (weekly, e.g.
# "Thu 08:30"). The first two expand to OnCalendar=*-*-* <val>:00; the weekly
# form puts the day in front, which is the only shape systemd accepts for it.
#
# The weekly form was added for the event scout: a digest of what is on in the
# coming weeks is a planning object, and sending it daily would turn a thing
# worth opening into a feed worth ignoring.
#
# NO job here may call a model. The box's AI keys are free tiers shared by every
# app, and a timer spends them with nobody asking (George, 2026-09-25). The
# frontier digest, feedback digest and event scout were removed for that reason;
# scripts/test/no-free-background-ai.ts walks every route below and fails if one
# can reach the model layer. Removing a name here removes its timer from the box
# on the next run (the prune below), so a retired job stops firing at a route
# that no longer exists.
declare -A SCHED=( [prune-debug-logs]="03:00" [autopilot-night]="02:30" [autopilot-plan]="19:00" [prune-agent-tokens]="05:00" [email-canary]="06:00" [check-left-behind]="06:10" [check-decisions]="06:15" [check-project-repos]="06:20" [check-waste]="06:25" [check-model-ids]="06:30" [check-telemetry]="06:45" [check-runner-version]="06:50" [sweep-orphan-alerts]="06:55" [sweep-temporary-chats]="04:40" [review-chats]="03:40" [send-digest-emails]="07:00" [orangecat-promote-backfill]="09:00" [downgrade-expired-plans]="09:30" [propose-checkins]="09:45" [reset-demo]="04:20" [reap-stale-runs]="*:15" [prd-watchdog]="*:02/5" [check-runner-stall]="*:30" [check-pending-approvals]="*:45" [sync-feedback-alerts]="*:10" [check-feedback-needs-you]="*:05/15" [check-site-live]="*:25" [check-live-items]="*:09/15" [sync-package-updates]="*:07/15" [check-gateway]="*:03/10" [purge-waitlist]="04:50" [purge-retention]="04:55" )
for name in "${!SCHED[@]}"; do
  # "Thu 08:30" carries a space; daily/hourly forms never do. Anything else
  # stays exactly as it was, so adding the weekly shape cannot change when an
  # existing job fires.
  if [[ "${SCHED[$name]}" == *" "* ]]; then
    ONCAL="${SCHED[$name]}:00"
  else
    ONCAL="*-*-* ${SCHED[$name]}:00"
  fi
  cat > "/etc/systemd/system/fc-cron@${name}.timer" <<TIMER
[Unit]
Description=Loki cron timer: ${name}

[Timer]
OnCalendar=${ONCAL}
Persistent=true
Unit=fc-cron@${name}.service

[Install]
WantedBy=timers.target
TIMER
done

# Prune: SCHED is the whole list, not just the additions. A timer on the box
# whose name is no longer in SCHED belongs to a retired job, and left in place
# it keeps calling a route that was deleted — `nudge-idle` was replaced by
# `autopilot-night` on 2026-10-10 and its timer went on hitting a 404 every
# night, failing the unit and paging the operator, because this installer only
# ever added. Disable it, delete the file, and clear the failed state its last
# run left behind so the alert clears with it.
# PRUNE:BEGIN
for unit in /etc/systemd/system/fc-cron@*.timer; do
  [ -e "$unit" ] || continue
  name="${unit##*/fc-cron@}"
  name="${name%.timer}"
  [ -n "${SCHED[$name]+set}" ] && continue
  systemctl disable --now "fc-cron@${name}.timer" >/dev/null 2>&1 || true
  rm -f "$unit"
  systemctl reset-failed "fc-cron@${name}.service" >/dev/null 2>&1 || true
  echo "✓ removed retired timer fc-cron@${name}"
done
# PRUNE:END

systemctl daemon-reload
# SSOT: enable exactly what SCHED declares. Listing the names a second time is
# how a new job gets a timer written and never enabled — silently never running.
for name in "${!SCHED[@]}"; do
  systemctl enable --now "fc-cron@${name}.timer" >/dev/null 2>&1
done

echo "✓ installed Loki cron timers (UTC):"
systemctl list-timers 'fc-cron@*' --all --no-pager | grep -E 'fc-cron|NEXT' || true
REMOTE
