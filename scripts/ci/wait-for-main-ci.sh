#!/usr/bin/env bash
# Wait until CI on this commit is green. Deploy runs this before checkout, so
# the repository has to be named: `gh` cannot read it from a git remote that
# is not there yet.
#
# Polls while CI is missing or still running. Stops only when a run for this
# commit succeeded, every finished run failed, or the wait ran out.
#
#   GH_REPO=owner/repo bash scripts/ci/wait-for-main-ci.sh "$SHA"
set -euo pipefail

SHA="${1:?commit sha}"
REPO="${GH_REPO:-${GITHUB_REPOSITORY:-}}"
TRIES="${WAIT_TRIES:-90}"
SLEEP="${WAIT_SLEEP:-10}"

if [ -z "$REPO" ]; then
  echo "GH_REPO is unset — cannot ask GitHub for CI on $SHA."
  exit 1
fi

for i in $(seq 1 "$TRIES"); do
  if ! json=$(gh run list --repo "$REPO" --workflow ci.yml --commit "$SHA" --limit 20 \
    --json status,conclusion,event); then
    echo "could not read CI for $SHA ($i)…"
    sleep "$SLEEP"
    continue
  fi
  success=$(printf '%s' "$json" | jq '[.[] | select(.conclusion == "success")] | length')
  pending=$(printf '%s' "$json" | jq '[.[] | select(.status != "completed")] | length')
  failed=$(printf '%s' "$json" | jq '[.[] | select(.conclusion == "failure")] | length')
  if [ "${success:-0}" -gt 0 ]; then
    echo "CI for $SHA is green — building."
    exit 0
  fi
  if [ "${pending:-0}" -eq 0 ] && [ "${failed:-0}" -gt 0 ]; then
    echo "CI for $SHA failed — not building."
    exit 1
  fi
  echo "waiting for CI on $SHA ($i)…"
  sleep "$SLEEP"
done

echo "CI for $SHA did not go green in time."
exit 1
