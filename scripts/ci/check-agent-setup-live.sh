#!/usr/bin/env bash
# Does what /agent-setup/prompt.md tells a new Claude Code user to do, against
# the live site, in a throwaway configuration: add the marketplace, install the
# plugin, and see Loki ask for the sign-in. The sign-in itself needs a person.
#
#   bash scripts/ci/check-agent-setup-live.sh        # needs `claude` on PATH
set -euo pipefail

page="${AGENT_SETUP_PAGE:-https://loki.orangecat.ch/agent-setup/prompt.md}"
CLAUDE_CONFIG_DIR="$(mktemp -d)"
export CLAUDE_CONFIG_DIR
trap 'rm -rf -- "$CLAUDE_CONFIG_DIR"' EXIT

text="$(curl -fsS --max-time 20 "$page")"
# The two commands as the page states them, so the page is what is tested. Only
# this exact shape is run, never whatever else the page may say.
add="$(grep -oE '^claude plugin marketplace add https://[A-Za-z0-9./_-]+$' <<<"$text" | head -n1)"
install="$(grep -oE '^claude plugin install [a-z0-9-]+@[a-z0-9-]+$' <<<"$text" | head -n1)"
[ -n "$add" ] && [ -n "$install" ] || { echo "✗ the page no longer states the two commands"; exit 1; }

read -ra cmd <<<"$add"; "${cmd[@]}"
read -ra cmd <<<"$install"; "${cmd[@]}"

servers="$(claude mcp list 2>&1)"
grep -E '^plugin:loki:loki:.*Needs authentication' <<<"$servers" || {
  echo "✗ installed, but Loki did not ask for a sign-in:"
  echo "$servers"
  exit 1
}
echo "✓ a new Claude Code installs Loki from the page and is asked to sign in"
