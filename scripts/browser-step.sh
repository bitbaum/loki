#!/usr/bin/env bash
# browser-step.sh — run ONE browser test at a time on a cloud box, with a
# memory ceiling, so two Chromiums cannot take the machine the way they did
# on 21 Dec 2026.
#
#   scripts/browser-step.sh -- playwright test
#   scripts/browser-step.sh -- npx tsx scripts/test/terminal-tabs-browser.ts
#
# The lock is ~/.loki/browser-step.lock, shared by every session on the box
# (the home folder is mounted into each sealed session). Memory defaults to
# 1536 MB (LOKI_BROWSER_MEMORY_MAX).
set -uo pipefail

if [ "${1:-}" = "--" ]; then shift; fi
if [ "$#" -lt 1 ]; then
  echo "usage: scripts/browser-step.sh -- <command…>" >&2
  exit 2
fi

LOCK="${LOKI_BROWSER_LOCK:-$HOME/.loki/browser-step.lock}"
MEM="${LOKI_BROWSER_MEMORY_MAX:-1536m}"
mkdir -p "$(dirname "$LOCK")"

# One at a time: wait for the lock, take over a lock whose holder is gone.
while ! mkdir "$LOCK" 2>/dev/null; do
  holder="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
    rm -rf "$LOCK"
    continue
  fi
  sleep 1
done
echo "$$" > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT

# A memory ceiling when the kernel offers one; otherwise the command still
# runs one at a time, which is the half that stops two Chromiums at once.
if command -v prlimit >/dev/null 2>&1; then
  bytes="$(awk -v m="$MEM" 'BEGIN{
    n=m; u=substr(m,length(m),1);
    if (u=="g"||u=="G") n=substr(m,1,length(m)-1)*1024*1024*1024;
    else if (u=="m"||u=="M") n=substr(m,1,length(m)-1)*1024*1024;
    else if (u=="k"||u=="K") n=substr(m,1,length(m)-1)*1024;
    printf "%d", n
  }')"
  prlimit --as="$bytes" -- "$@"
else
  "$@"
fi
