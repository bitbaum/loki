#!/usr/bin/env bash
# Tests for live-is-newer.sh: an older deploy that finishes late must not
# replace a newer one, and nothing unanswerable may block a deploy.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
PASS=0; FAIL=0
expect() {
  if [ "$2" = "$3" ]; then printf '  ✓ %s\n' "$1"; PASS=$((PASS + 1))
  else printf '  ✗ %s (want %s, got %s)\n' "$1" "$2" "$3"; FAIL=$((FAIL + 1)); fi
}

LIVE_IS_NEWER_LIB_ONLY=1
# shellcheck source=/dev/null
source "$HERE/live-is-newer.sh"
unset LIVE_IS_NEWER_LIB_ONLY

echo "the live commit, read from the release's name:"
expect "a release" 274ccb6 "$(live_sha /opt/tlonix/releases/20261226-185102-274ccb6)"
expect "a release without a commit" "" "$(live_sha /opt/tlonix/releases/20261226-185102-nosha)"
expect "a legacy release (a time, not a commit)" "" "$(live_sha /opt/tlonix/legacy-1766770000)"
expect "nothing live yet" "" "$(live_sha "")"

# the whole script, with GitHub's answer given by a stand-in
TMP="$(mktemp -d)"
[ -n "$TMP" ] && [ -d "$TMP" ] || exit 1
trap 'rm -rf "$TMP"' EXIT
printf '#!/usr/bin/env bash\n[ -n "$FAKE" ] || exit 1\necho "$FAKE"\n' > "$TMP/gh"
chmod +x "$TMP/gh"
ask() {
  FAKE="$1" PATH="$TMP:$PATH" bash "$HERE/live-is-newer.sh" o/r edf2a267 "${2-/opt/x/releases/20261226-185102-274ccb6}" >/dev/null 2>&1
  echo $?
}

echo "what is done with the answer:"
expect "the older one is skipped" 3 "$(ask behind)"
expect "the newer one ships" 0 "$(ask ahead)"
expect "the same one ships again" 0 "$(ask identical)"
expect "another branch ships" 0 "$(ask diverged)"
expect "no answer from GitHub ships" 0 "$(ask "")"
expect "no known live commit ships" 0 "$(ask behind "")"

echo "$PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
