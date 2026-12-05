#!/usr/bin/env sh
# heavy-step.sh — run ONE heavy command (tsc, lint, a full test run) at a time
# on the box, behind ~/.loki/heavy-step.lock.
#
#   scripts/heavy-step.sh <what> -- <command…>
#   scripts/heavy-step.sh "tsc" -- pnpm exec tsc --noEmit
#
# The lock is a directory (mkdir is atomic). This script is the one way to
# take it, so the lock always says who holds it:
#
#   ~/.loki/heavy-step.lock/owner   tab=<tab> pid=<pid> at=<iso> what=<what>
#
# and the owner file is touched every 30 s while the command runs — its mtime
# is the holder's heartbeat. A lock whose pid is gone and whose heartbeat is
# older than 10 minutes is stale: the next taker says so in the log and takes
# it, instead of every lane waiting on a lock nobody holds. (A lane killed
# mid-verify left one for over an hour on 2026-12-05, and the only tool was a
# person running rmdir.) Format and thresholds: src/lib/heavy-lock.ts.
#
# Waits for the lock and for memory are waits, not work: callers that keep a
# watchdog (the pre-push hook) read HEAVY_STEP_WAITED from the file named in
# HEAVY_STEP_WAIT_FILE and do not count them.
#
# A session that waits says so too:
#
#   ~/.loki/heavy-step.waiting/<tab>.<pid>   tab=<tab> pid=<pid> at=<iso> what=<what>
#
# touched every 20 s while it waits and removed when it gets the lock or
# gives up. A waiting session prints nothing, which is exactly what an idle
# one looks like from outside: on 2026-12-05 a lane with 144 uncommitted files
# was closed as idle while it waited here. The runner reads these records and
# never closes a session that has a fresh one (lib/session-keep).
set -u
LOCK="${LOKI_HEAVY_LOCK:-$HOME/.loki/heavy-step.lock}"
LOG="$(dirname "$LOCK")/heavy-step.log"
STALE_S="${LOKI_HEAVY_LOCK_STALE_S:-600}"
MIN_FREE_MB="${LOKI_HEAVY_MIN_FREE_MB:-1500}"
what="${1:-heavy step}"
[ "$#" -gt 0 ] && shift
[ "${1:-}" = "--" ] && shift
if [ "$#" -eq 0 ]; then
  echo "usage: scripts/heavy-step.sh <what> -- <command…>" >&2
  exit 64
fi
who="${LOKI_TAB:-${LOKI_SESSION_TAB:-$(basename "$(dirname "$PWD")" 2>/dev/null)}}"
note() { printf '%s %s %s\n' "$(date -u +%FT%TZ)" "$who" "$1" >> "$LOG" 2>/dev/null || :; }
WAITING="$(dirname "$LOCK")/heavy-step.waiting"
# A tab is a project name, or project~runid: nothing that is a path.
waiter="$WAITING/$(printf '%s' "$who" | tr -c 'A-Za-z0-9._~-' '_').$$"
stop_waiting() { rm -f "$waiter" 2>/dev/null || :; }
trap stop_waiting EXIT
trap 'exit 130' INT TERM

lock_is_stale() {
  _owner="$LOCK/owner"
  # A lock that is gone is not stale, it is free: the holder released it
  # between our mkdir and this look. Its age read as "since 1970", so a lane
  # that takes the lock once per test group had a one-second-old lock taken
  # from under it, and two heavy steps ran at once (2026-12-05 21:42 UTC).
  # What cannot be read is never judged old.
  _beat=$(stat -c %Y "$_owner" 2>/dev/null || stat -c %Y "$LOCK" 2>/dev/null || echo "")
  case "$_beat" in '' | *[!0-9]*) return 1 ;; esac
  _age=$(( $(date +%s) - _beat ))
  _pid=$(sed -n 's/.*pid[= ]\([0-9][0-9]*\).*/\1/p' "$_owner" 2>/dev/null | head -1)
  # A holder whose process we can see alive is never stale. One we cannot see
  # (another sandbox) is judged by its heartbeat alone, with twice the window.
  if [ -n "$_pid" ] && kill -0 "$_pid" 2>/dev/null; then return 1; fi
  if [ -n "$_pid" ] && [ -d "/proc/$_pid" ]; then return 1; fi
  # Only a lock THIS script wrote keeps a heartbeat. One taken by a bare
  # mkdir (older lanes, a person) has none, so its age says nothing about
  # whether a long verify still runs under it: that is left alone until it is
  # hours old, and is never taken on a heartbeat that was never kept.
  if ! grep -q '^tab=.* pid=[0-9][0-9]* at=' "$_owner" 2>/dev/null; then
    [ "$_age" -gt "${LOKI_HEAVY_LOCK_LEGACY_STALE_S:-10800}" ]
    return
  fi
  [ "$_age" -gt $(( STALE_S * 2 )) ]
}

waited=0
mkdir -p "$(dirname "$LOCK")" 2>/dev/null || :
until mkdir "$LOCK" 2>/dev/null; do
  # The lock that is judged is the lock that is taken over: if its owner
  # record changed while we looked, somebody else holds it now.
  _seen=$(cat "$LOCK/owner" 2>/dev/null | tr '\n' ' ')
  if lock_is_stale && [ "$(cat "$LOCK/owner" 2>/dev/null | tr '\n' ' ')" = "$_seen" ]; then
    note "stale lock taken over (was: $_seen)"
    echo "→ heavy-step: the lock's holder is gone ($_seen); taking it over"
    rm -f "$LOCK/owner" 2>/dev/null
    rmdir "$LOCK" 2>/dev/null || :
    continue
  fi
  if [ "$waited" -eq 0 ]; then
    echo "→ heavy-step: waiting for $(cat "$LOCK/owner" 2>/dev/null | tr '\n' ' ')"
    mkdir -p "$WAITING" 2>/dev/null || :
    printf 'tab=%s pid=%s at=%s what=%s\n' "$who" "$$" "$(date -u +%FT%TZ)" "$what" > "$waiter" 2>/dev/null || :
  else
    # The record's mtime is the waiter's heartbeat.
    touch "$waiter" 2>/dev/null || :
  fi
  sleep "${LOKI_HEAVY_WAIT_STEP_S:-20}"
  waited=$(( waited + 20 ))
done
stop_waiting
printf 'tab=%s pid=%s at=%s what=%s\n' "$who" "$$" "$(date -u +%FT%TZ)" "$what" > "$LOCK/owner"
note "lock taken ($what)"
(
  while sleep 30; do touch "$LOCK/owner" 2>/dev/null || exit 0; done
) </dev/null >/dev/null 2>&1 &
beat=$!
release() {
  stop_waiting
  kill "$beat" 2>/dev/null || :
  # Only a lock this process took is removed.
  if grep -q "pid=$$ " "$LOCK/owner" 2>/dev/null; then
    rm -f "$LOCK/owner"
    rmdir "$LOCK" 2>/dev/null || :
    note "lock released ($what)"
  fi
}
trap release EXIT
trap 'exit 130' INT TERM

# Memory: wait, holding the lock, until the box has room for one heavy step.
free_mb() { awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 99999; }
while [ "$(free_mb)" -lt "$MIN_FREE_MB" ]; do
  echo "→ heavy-step: $(free_mb) MB free, waiting for $MIN_FREE_MB"
  sleep 20
  waited=$(( waited + 20 ))
done
[ -n "${HEAVY_STEP_WAIT_FILE:-}" ] && echo "$waited" >> "$HEAVY_STEP_WAIT_FILE"

# No heap cap of its own: the typecheck of this repo needs more than 1.5 GB
# (it died at 1536 MB on 2026-12-05), and a cap that kills the gate is not a
# safety. A caller that wants one sets NODE_OPTIONS itself.
"$@"
