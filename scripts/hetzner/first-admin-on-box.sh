#!/usr/bin/env bash
#
# Name the first admin of a freshly created site, ON THE BOX.
#
#   first-admin-on-box.sh <slug> <orangecat-subject>
#
# bitbaum/fleet AGENTS.md, "The back office", rule 2: the first admin is named
# when the product is deployed, as the OrangeCat identity of the person it is
# for, so that person signs in and is the admin with no setup step. A product
# reads the name from OWNER_ACTOR_IDS in its runtime env and counts it only
# while it has no admin yet (`@bitbaum/accountkit/auth/managers`,
# `isBootstrapAdmin`). An app that does not read the variable ignores the line.
#
# One line, written once, in /opt/<slug>/shared/.env:
#
#   - a line that is already there is NEVER replaced and never added to,
#     whatever it holds (an empty value included): who runs a product is a
#     decision somebody made, not a side effect of re-running a script;
#   - the env file is never created here. register-site.sh makes it, and calls
#     this only in the run that made it, so no site that existed before is
#     touched;
#   - the subject is checked against a strict pattern before anything reaches
#     the box, and travels as a positional argument to a quoted script.
#
# The subject is identity data: it is never printed, here or on the box.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
source "$HERE/lib.sh"

SLUG="${1:-}"; SUBJECT="${2:-}"
[[ "$SLUG" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]] || {
  echo "usage: first-admin-on-box.sh <slug> <orangecat-subject>" >&2; exit 2; }
# A uuid (OrangeCat's `sub` today) or another opaque id of the same alphabet.
# The same pattern as FIRST_ADMIN_SUBJECT in src/lib/site-cd.ts.
[[ "$SUBJECT" =~ ^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$ ]] || {
  echo "first-admin-on-box.sh: the subject is not a plain account id — nothing written" >&2; exit 2; }

ssh_box() {
  if [ -r "${DEPLOY_KEY_PATH:-}" ]; then
    ssh -o BatchMode=yes -o ConnectTimeout=20 -i "$DEPLOY_KEY_PATH" "$BOX" "$@"
  else
    ssh -o BatchMode=yes -o ConnectTimeout=20 "$BOX" "$@"
  fi
}

# Everything below runs on the box. Arguments are validated above and passed
# positionally; the script body is quoted, so nothing is interpolated twice.
# FIRST_ADMIN_OPT moves /opt for test-first-admin.sh, which runs this half
# locally; over a real ssh it is not set and /opt is used.
ssh_box bash -s -- "$SLUG" "$SUBJECT" <<'BOX'
set -euo pipefail
SLUG="$1"; SUBJECT="$2"
ENV_FILE="${FIRST_ADMIN_OPT:-/opt}/$SLUG/shared/.env"

[ -f "$ENV_FILE" ] || { echo "no $ENV_FILE — first admin not named" >&2; exit 1; }
if grep -qE '^[[:space:]]*(export[[:space:]]+)?OWNER_ACTOR_IDS=' "$ENV_FILE"; then
  echo "OWNER_ACTOR_IDS is already in $ENV_FILE — left as it is" >&2
  exit 0
fi
# A last line without its newline would swallow the one added here.
if [ -s "$ENV_FILE" ] && [ -n "$(tail -c 1 "$ENV_FILE")" ]; then printf '\n' >> "$ENV_FILE"; fi
printf 'OWNER_ACTOR_IDS=%s\n' "$SUBJECT" >> "$ENV_FILE"
echo "OWNER_ACTOR_IDS written to $ENV_FILE" >&2
BOX
