#!/usr/bin/env bash
# Counts today's (UTC) GitHub Actions runs that did work, across the
# organisation, and warns when there are many. It only reads: it changes no
# setting, and nothing runs after a warning but the person who reads it.
#
# Why: GitHub hid the organisation on 2026-11-15 after runs grew to about 2,100
# a day. Until 2026-12-23 this script also switched Actions off for the whole
# organisation above a limit; the owner ended that, because it stops every
# repository's deploys to save on one repository's runs.
#
# Not counted: runs GitHub skipped (a workflow_run start with nothing to do
# ends as "skipped"), cancelled runs, and runs still waiting to start.
#
# WARN_LEVELS="300 400" sets the levels.
# Install the hourly timer: bash scripts/ci/actions-run-guard.sh --install
# That copies this file, so run it again after a change here.
set -euo pipefail

ORG="${ORG:-bitbaum}"
WARN_LEVELS="${WARN_LEVELS:-300 400}"
GH="${GH_BIN:-gh}"

for level in $WARN_LEVELS; do
  [[ "$level" =~ ^[0-9]+$ ]] || { echo "actions-run-guard: WARN_LEVELS must be numbers, got: $WARN_LEVELS" >&2; exit 1; }
done

if [ "${1:-}" = "--install" ]; then
  units="$HOME/.config/systemd/user"
  mkdir -p "$units" "$HOME/.local/bin"
  install -m 755 "$0" "$HOME/.local/bin/actions-run-guard"
  printf '[Unit]\nDescription=Warn when many GitHub Actions runs did work today\n\n[Service]\nType=oneshot\nExecStart=%s\n' \
    "$HOME/.local/bin/actions-run-guard" >"$units/actions-run-guard.service"
  printf '[Unit]\nDescription=Hourly GitHub Actions run count\n\n[Timer]\nOnCalendar=hourly\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n' \
    >"$units/actions-run-guard.timer"
  systemctl --user daemon-reload
  systemctl --user enable --now actions-run-guard.timer
  echo "installed: actions-run-guard.timer (warns at $WARN_LEVELS runs a day, changes nothing)"
  exit 0
fi

today=$(date -u +%F)
repos=$("$GH" api "/orgs/$ORG/repos?per_page=100" --paginate --jq '.[]|select(.archived|not)|.name')
[ -n "$repos" ] || { echo "actions-run-guard: could not list $ORG repositories" >&2; exit 1; }

# One line per run that did work, over every page of the repository's runs.
worked='.workflow_runs[]
  | select(.status == "completed" or .status == "in_progress")
  | select(.conclusion != "skipped" and .conclusion != "cancelled")
  | .id'

total=0
unread=0
counts=""
for repo in $repos; do
  if ids=$("$GH" api "/repos/$ORG/$repo/actions/runs?created=$today&per_page=100" --paginate --jq "$worked" 2>/dev/null); then
    n=$(awk 'NF' <<<"$ids" | wc -l)
    total=$((total + n))
    if [ "$n" -gt 0 ]; then counts+="$((n)) $repo"$'\n'; fi
  else
    unread=$((unread + 1))
  fi
done
echo "actions-run-guard: $total runs did work on $today (warns at $WARN_LEVELS, unread repositories: $unread)"

reached=0
for level in $WARN_LEVELS; do
  if [ "$total" -ge "$level" ] && [ "$level" -gt "$reached" ]; then reached=$level; fi
done
if [ "$reached" -gt 0 ]; then
  top=$(sort -k1,1nr -k2,2 <<<"$counts" | awk 'NF && ++i <= 5 { printf "%s%s %s", (i > 1 ? ", " : ""), $2, $1 }')
  msg="$total GitHub Actions runs did work in $ORG today (warning level $reached). Most: $top."
  echo "actions-run-guard: WARNING: $msg"
  if command -v notify-send >/dev/null; then notify-send "Many Actions runs today" "$msg" || true; fi
fi
# An unread repository is not a zero: fail loudly so the timer shows it.
[ "$unread" -eq 0 ]
