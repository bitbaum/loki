#!/usr/bin/env bash
#
# Loki's public switches, read and flipped on the box: the env file the running
# app sources (BOX_LOKI_ENV) holds them, and nothing off the box can edit it.
#
# WHY
# ---
# Opening sign-ups is one line in that file and a restart. Until this script
# the only way to write that line was a shell on the box, which made "open
# sign-ups" a job for whoever happened to hold a key that day. Now it is a
# workflow run anyone with the owner's word can read back afterwards.
#
# ONLY SWITCHES, NEVER SECRETS. The list below is closed: each row is a
# non-secret on/off value this script may write. Anything else in the file is
# reported as "set" or "not set" by name and never printed, never written.
#
# Usage (from the workflow; needs ssh to the box as ubuntu):
#   loki-switches.sh show
#   loki-switches.sh open  signups
#   loki-switches.sh close signups      (or payments, marketplace, sales, sharing)
#
# Overridable for tests (test-loki-switches.sh): LOKI_SWITCHES_LOCAL=1 runs the
# box half here against BOX_LOKI_ENV with no ssh, no sudo and no restart.
set -euo pipefail

. "$(dirname "${BASH_SOURCE[0]}")/_box-env.sh"   # SSOT: BOX_UBUNTU, BOX_LOKI_ENV

ACTION="${1:?usage: loki-switches.sh show | open <switch> | close <switch>}"
SWITCH="${2:-}"

# switch | variable | the value that means "on". Off is the line removed:
# every reader of these fails closed on anything but the exact on-value.
SWITCHES="signups|LOKI_SIGNUPS_OPEN|true payments|LOKI_PAYMENTS_OPEN|1 marketplace|LOKI_MARKETPLACE_OPEN|1 sales|LOKI_COMPUTE_SALES_OPEN|1 sharing|LOKI_COMPUTER_SHARING|1"

# What a person can rely on once sign-ups are open. Names only.
READINESS="LOKI_OPERATOR_USER_ID BYOK_SEAL_SECRET GROQ_API_KEY OPENROUTER_API_KEY OPENROUTER_MANAGEMENT_KEY ORANGECAT_WEBHOOK_SECRET ORANGECAT_OAUTH_CLIENT_ID OPENROUTER_FREE_BUILD_KEY LOKI_BUSINESS_INPUTS_FILE"

case "$ACTION" in
  show) ;;
  open|close)
    row="$(printf '%s\n' "$SWITCHES" | tr ' ' '\n' | grep -E "^${SWITCH//[^a-z]/}\|" || true)"
    [ -n "$SWITCH" ] && [ -n "$row" ] || { echo "✗ unknown switch: '${SWITCH}' (known: $(printf '%s' "$SWITCHES" | tr ' ' '\n' | cut -d'|' -f1 | tr '\n' ' '))" >&2; exit 2; }
    ;;
  *) echo "✗ unknown action: $ACTION (show|open|close)" >&2; exit 2 ;;
esac

remote() {
  if [ "${LOKI_SWITCHES_LOCAL:-}" = 1 ]; then SUDO="" RESTART=0 bash -s; else ssh -o BatchMode=yes "$BOX_UBUNTU" 'SUDO=sudo RESTART=1 bash -s'; fi
}

remote <<REMOTE
set -euo pipefail
ENVF=$(printf %q "$BOX_LOKI_ENV")
ACTION=$(printf %q "$ACTION")
ROW=$(printf %q "${row:-}")
SWITCHES=$(printf %q "$SWITCHES")
READINESS=$(printf %q "$READINESS")
\$SUDO test -f "\$ENVF" || { echo "✗ \$ENVF does not exist"; exit 1; }
value_of() { \$SUDO grep -E "^\$1=" "\$ENVF" | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"\$//' || true; }

if [ "\$ACTION" != show ]; then
  var="\$(printf '%s' "\$ROW" | cut -d'|' -f2)"; on="\$(printf '%s' "\$ROW" | cut -d'|' -f3)"
  before="\$(value_of "\$var")"
  tmp="\$(mktemp)"
  \$SUDO grep -vE "^\$var=" "\$ENVF" > "\$tmp" || true
  [ "\$ACTION" = open ] && printf '%s=%s\n' "\$var" "\$on" >> "\$tmp"
  \$SUDO cp "\$ENVF" "\$ENVF.before-switch"
  \$SUDO sh -c "cat '\$tmp' > '\$ENVF'"; rm -f "\$tmp"
  after="\$(value_of "\$var")"
  echo "\$var: '\${before:-unset}' → '\${after:-unset}'"
  if [ "\$before" = "\$after" ]; then
    echo "already so; not restarted"
  elif [ "\$RESTART" = 1 ]; then
    sudo systemctl restart loki-app
    sleep 6
    echo "loki-app: \$(systemctl is-active loki-app || true)"
    systemctl is-active --quiet loki-app || { echo "✗ loki-app did not come back; restoring the file"; sudo cp "\$ENVF.before-switch" "\$ENVF"; sudo systemctl restart loki-app; exit 1; }
  fi
fi

echo "— switches —"
for r in \$SWITCHES; do
  var="\$(printf '%s' "\$r" | cut -d'|' -f2)"; on="\$(printf '%s' "\$r" | cut -d'|' -f3)"
  [ "\$(value_of "\$var")" = "\$on" ] && echo "\$(printf '%s' "\$r" | cut -d'|' -f1): OPEN (\$var=\$on)" || echo "\$(printf '%s' "\$r" | cut -d'|' -f1): closed (\$var is not '\$on')"
done
echo "— what an open door relies on (names only) —"
for n in \$READINESS; do
  [ -n "\$(value_of "\$n")" ] && echo "\$n: set" || echo "\$n: not set"
done
REMOTE
