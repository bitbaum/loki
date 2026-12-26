#!/usr/bin/env bash
# live-is-newer.sh — would this deploy put an OLDER commit over a newer one?
#
# Usage: live-is-newer.sh <owner/repo> <shipping_sha> <live_release_path>
#   exit 0 → ship
#   exit 3 → the live site already holds this commit and more: skip quietly
#
# Two merges a minute apart deploy in the order their checks FINISH, not the
# order they were merged. On 2026-12-26 tlonix served a new page at 18:54Z; at
# 19:00Z the deploy of the merge BEFORE it ended and put the old page back.
# Both deploys were green, and the owner found it.
#
# check-not-behind.sh asks the same question of Loki's own deploy, from a full
# checkout. This runs for every app, on a checkout one commit deep, so GitHub
# is asked how the two commits relate. Only a clear "behind" skips: whatever
# cannot be answered ships, as before.
#
# A deploy started by hand is the way to roll back, so the caller does not ask.
set -uo pipefail

# The answer, given GitHub's word for shipping relative to live. No network.
verdict() {
  case "$1" in
    behind) echo SKIP ;;
    *) echo SHIP ;; # ahead, identical, diverged, or no answer
  esac
}

# The commit at the end of /opt/<app>/releases/<date>-<time>-<sha>
live_sha() {
  local sha="${1##*-}"
  [[ "$1" == */releases/* && "$sha" =~ ^[0-9a-f]{7,40}$ ]] && echo "$sha"
}

if [ -n "${LIVE_IS_NEWER_LIB_ONLY:-}" ]; then
  return 0 2>/dev/null || exit 0
fi

NWO="${1:?usage: live-is-newer.sh <owner/repo> <shipping_sha> <live_release_path>}"
SHIPPING="${2:?no commit to ship}"
LIVE="$(live_sha "${3:-}")"

if [ -z "$LIVE" ]; then
  echo "[live-is-newer] the live release names no commit — shipping"
  exit 0
fi
relation="$(gh api "repos/$NWO/compare/$LIVE...$SHIPPING" --jq .status 2>/dev/null)" || relation=""
if [ "$(verdict "$relation")" = SKIP ]; then
  echo "[live-is-newer] ${LIVE:0:8} is live and already contains ${SHIPPING:0:8} — skipping"
  exit 3
fi
echo "[live-is-newer] ${LIVE:0:8} → ${SHIPPING:0:8} (${relation:-unknown}) — shipping"
