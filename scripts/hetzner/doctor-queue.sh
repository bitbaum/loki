#!/usr/bin/env bash
# READ-ONLY: why does a start wait? For the starts no computer has taken yet:
# how old each is, when it may be tried again, and what could keep a builder
# from taking it; and what the builder itself said about its places.
#
# WHY THIS EXISTS. On 26 Dec 2026 four starts had waited six hours for "a free
# place" while the builder said it had one, and nothing outside the server
# could tell why.
#
# The repository is public and so are its run logs: no project, tab, title,
# prompt or account is printed. Only kinds, times, counts and reasons.
#
# Run from GitHub: gh workflow run box-doctor.yml -f what=queue
# Usage (on the box, as root): bash doctor-queue.sh [hours=8]
set -u
SINCE="${1:-8}"
case "$SINCE" in '' | *[!0-9]*) SINCE=8 ;; esac
hr() { printf '\n=== %s ===\n' "$1"; }
psqlq() {
  sudo -u postgres psql -d loki -X -A -F ' | ' -P footer=off -c "$1" 2>&1 | cut -c1-260
}

hr "1. Starts not taken yet (oldest first)"
psqlq "select left(id::text,8) as id, type,
  round(extract(epoch from now()-created_at)/60) as age_min,
  coalesce(payload->>'priority','-') as priority,
  coalesce(payload->>'channel','-') as channel,
  claimed_at is not null as claimed,
  (payload->>'machineId') is not null as for_one_machine,
  (payload->>'takenBy') is not null as taken_by,
  round(extract(epoch from (payload->>'notBefore')::timestamptz-now())) as due_in_s,
  coalesce(payload->>'heldFor','-') as held_for,
  coalesce(payload->'heldLane'->>'reason','-') as hold,
  coalesce(payload->'heldLane'->>'detail','-') as detail,
  coalesce(payload->>'yieldsTo','-') as yields_to,
  round(extract(epoch from now()-(payload->>'heldSince')::timestamptz)/60) as held_min
  from pending_commands
  where executed_at is null and type in ('dispatch','launch_agent','inject')
  order by created_at limit 30"

hr "2. Commands taken in the last hour, by kind"
psqlq "select type, coalesce(payload->>'channel','-') as channel, count(*),
  round(extract(epoch from now()-max(claimed_at))) as last_s_ago
  from pending_commands where claimed_at > now() - interval '1 hour' group by 1,2 order by 3 desc"

hr "3. What each computer last said (newest first)"
psqlq "select channel,
  round(extract(epoch from now()-observed_at)) as said_s_ago, runner_version,
  jsonb_array_length(coalesce(to_jsonb(open_tabs),'[]'::jsonb)) as tabs,
  machine->'newSessionHold'->>'reason' as hold, machine->'newSessionHold'->>'detail' as detail
  from runtime_snapshots order by observed_at desc limit 8"

hr "4. The builder's own log, last ${SINCE}h (refusals and starts, counted)"
log() { journalctl -u 'loki-box-runner*' --since "${SINCE} hours ago" --no-pager -q "$@" 2>/dev/null; }
log -o cat \
  | grep -oE '\[lane-admission\] .* waits: [a-z-]+ \([^)]*\)|\[poller\] claimed [a-z_]+|\[lane-reaper\] (would )?(close|forget tab|closed|forgot tab|STUCK)|\[lane-census\] failed|\[poller\] loop (started|error)' \
  | sed -E 's/\[lane-admission\] .* waits: /[lane-admission] waits: /' \
  | sort | uniq -c | sort -rn | head -25
echo "-- the last refusal, then the last start, by the clock (now $(date -Is | cut -c1-19)):"
for p in 'lane-admission' 'claimed (dispatch|launch_agent)'; do
  log -o short-iso | grep -E "$p" | tail -1 | cut -c1-19
done

echo
echo "doctor-queue: done (nothing was changed)."
