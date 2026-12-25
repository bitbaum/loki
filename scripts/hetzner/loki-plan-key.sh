#!/usr/bin/env bash
#
# Puts OpenRouter's management key into Loki's env on the box. With it each
# paid plan gets its own key, capped by OpenRouter at the plan's dollars
# (src/lib/plan-engine/grant.ts).
#
# WHY
# ---
# The key was made on 8 Dec 2026 and never arrived: nothing off the box could
# write it, OpenRouter shows a key once, and Loki read "not set" for two weeks.
#
# The key comes in on stdin and is never an argument, never printed, and only
# written once OpenRouter has said it is a management key.
#
# Usage (from the workflow; needs ssh to the box as ubuntu):
#   printf '%s' "$KEY" | loki-plan-key.sh
#
# Overridable for tests (test-loki-plan-key.sh): LOKI_SWITCHES_LOCAL=1 runs the
# box half here against BOX_LOKI_ENV with no ssh, no sudo and no restart, and
# OPENROUTER_KEYS_URL answers for OpenRouter.
set -euo pipefail

. "$(dirname "${BASH_SOURCE[0]}")/_box-env.sh"   # SSOT: BOX_UBUNTU, BOX_LOKI_ENV

VAR=OPENROUTER_MANAGEMENT_KEY
KEYS_URL="${OPENROUTER_KEYS_URL:-https://openrouter.ai/api/v1/keys}"

KEY="$(tr -d '[:space:]')"
[[ "$KEY" =~ ^sk-or-[A-Za-z0-9_-]{20,200}$ ]] || { echo "✗ this is not an OpenRouter key (they begin with sk-or-)" >&2; exit 2; }

# Only a management key may list keys: an ordinary one is refused here.
code="$(printf 'header = "Authorization: Bearer %s"\n' "$KEY" \
  | curl -sS -m 20 -o /dev/null -w '%{http_code}' -K - "$KEYS_URL" || true)"
[ "$code" = 200 ] || { echo "✗ OpenRouter does not accept this as a management key (answer: ${code:-none}). Nothing was changed." >&2; exit 1; }
echo "OpenRouter accepts the key"

remote() {
  if [ "${LOKI_SWITCHES_LOCAL:-}" = 1 ]; then SUDO="" RESTART=0 bash -s; else ssh -o BatchMode=yes "$BOX_UBUNTU" 'SUDO=sudo RESTART=1 bash -s'; fi
}

remote <<REMOTE
set -euo pipefail
umask 077
ENVF=$(printf %q "$BOX_LOKI_ENV")
VAR=$VAR
KEY=$KEY
\$SUDO test -f "\$ENVF" || { echo "✗ \$ENVF does not exist"; exit 1; }
if \$SUDO grep -q "^\$VAR=" "\$ENVF" && [ "\$(\$SUDO sed -n "s/^\$VAR=//p" "\$ENVF" | tail -n1)" = "\$KEY" ]; then
  echo "already so; not restarted"; exit 0
fi
tmp="\$(mktemp)"; trap 'rm -f "\$tmp"' EXIT
\$SUDO grep -v "^\$VAR=" "\$ENVF" > "\$tmp" || true
printf '%s=%s\n' "\$VAR" "\$KEY" >> "\$tmp"
\$SUDO cp -p "\$ENVF" "\$ENVF.before-switch"
\$SUDO sh -c "cat '\$tmp' > '\$ENVF'"
echo "\$VAR: set"
if [ "\$RESTART" = 1 ]; then
  sudo systemctl restart loki-app
  sleep 6
  systemctl is-active --quiet loki-app || { echo "✗ loki-app did not come back; restoring the file"; sudo cp "\$ENVF.before-switch" "\$ENVF"; sudo systemctl restart loki-app; exit 1; }
  echo "loki-app: active"
fi
REMOTE
