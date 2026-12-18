#!/usr/bin/env bash
# Counts today's (UTC) GitHub Actions runs across the organisation and switches
# Actions off for the whole organisation above a limit.
#
# Why: GitHub hid the organisation on 2026-11-15 after runs grew to about 2,100
# a day. 500 is about 3.5 times a heavy day since (144 on 2026-12-14) and under
# a quarter of that peak.
#
# Turn Actions back on, after finding what ran away:
#   gh api -X PUT /orgs/bitbaum/actions/permissions -f enabled_repositories=all
# Install the hourly timer: bash scripts/ci/actions-run-guard.sh --install
set -euo pipefail

ORG="${ORG:-bitbaum}"
LIMIT="${LIMIT:-500}"
GH="${GH_BIN:-gh}"

if [ "${1:-}" = "--install" ]; then
  units="$HOME/.config/systemd/user"
  mkdir -p "$units" "$HOME/.local/bin"
  install -m 755 "$0" "$HOME/.local/bin/actions-run-guard"
  printf '[Unit]\nDescription=Stop GitHub Actions if the daily run count runs away\n\n[Service]\nType=oneshot\nExecStart=%s\n' \
    "$HOME/.local/bin/actions-run-guard" >"$units/actions-run-guard.service"
  printf '[Unit]\nDescription=Hourly GitHub Actions run count\n\n[Timer]\nOnCalendar=hourly\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n' \
    >"$units/actions-run-guard.timer"
  systemctl --user daemon-reload
  systemctl --user enable --now actions-run-guard.timer
  echo "installed: actions-run-guard.timer (limit $LIMIT runs a day)"
  exit 0
fi

today=$(date -u +%F)
repos=$("$GH" api "/orgs/$ORG/repos?per_page=100" --paginate --jq '.[]|select(.archived|not)|.name')
[ -n "$repos" ] || { echo "actions-run-guard: could not list $ORG repositories" >&2; exit 1; }

total=0
unread=0
for repo in $repos; do
  if n=$("$GH" api "/repos/$ORG/$repo/actions/runs?created=$today&per_page=1" --jq .total_count 2>/dev/null) &&
    [[ "$n" =~ ^[0-9]+$ ]]; then
    total=$((total + n))
  else
    unread=$((unread + 1))
  fi
done
echo "actions-run-guard: $total runs on $today (limit $LIMIT, unread repositories: $unread)"

if [ "$total" -gt "$LIMIT" ]; then
  "$GH" api -X PUT "/orgs/$ORG/actions/permissions" -f enabled_repositories=none
  msg="GitHub Actions switched OFF for $ORG: $total runs today, limit $LIMIT."
  echo "actions-run-guard: $msg"
  command -v notify-send >/dev/null && notify-send -u critical "Actions paused" "$msg" || true
  exit 2
fi
# An unread repository is not a zero: fail loudly so the timer shows it.
[ "$unread" -eq 0 ]
