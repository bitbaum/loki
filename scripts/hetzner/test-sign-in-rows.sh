#!/usr/bin/env bash
# Every product with accounts can be signed in to with the shared sign-in
# (Google, GitHub: Heteronymous). The button hides itself while its secret is
# missing, so an app nobody registered looks finished and offers a password
# form: OrangeCat Studio, Nerd and Klangy went live like that (2026-12-26).
#
# A `product` row in apps.conf with a host database (db is not '-' and not
# `supabase:`) needs a `morulia|SIGNIN_CLIENT_SECRET_…|pair:<app>:…` row in
# app-secrets.sh. An app that cannot have one is named below, with the reason.
#
# Run: bash scripts/hetzner/test-sign-in-rows.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# <app>|<why it has no shared sign-in>
EXEMPT=""

missing() {  # missing <apps.conf> <app-secrets.sh>
  local app db kind
  while IFS='|' read -r app _ _ _ _ db _ kind _; do
    case "$app" in ''|\#*) continue ;; esac
    [ "$kind" = product ] || continue
    case "$db" in -|supabase:*) continue ;; esac
    grep -q "^$app|." <<< "$EXEMPT" && continue
    grep -qE "^morulia\|SIGNIN_CLIENT_SECRET_[A-Z0-9_]+\|pair:$app:SIGNIN_CLIENT_SECRET\$" "$2" || echo "$app"
  done < "$1"
}

# The rule itself, on made-up rows.
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
cat > "$TMP/apps.conf" <<'ROWS'
# a comment
with|4010|with.example|/x|.|with|bitbaum|product|live|-|-|-
without|4011|without.example|/x|.|without|bitbaum|product|live|-|-|-
page|4012|page.example|/x|.|-|bitbaum|product|live|-|-|-
client|4013|client.example|/x|.|client|someone|client-site|live|-|-|-
ROWS
echo 'morulia|SIGNIN_CLIENT_SECRET_WITH|pair:with:SIGNIN_CLIENT_SECRET' > "$TMP/secrets"
[ "$(missing "$TMP/apps.conf" "$TMP/secrets")" = without ] \
  || { echo "  ✗ the rule does not name exactly the unregistered product" >&2; exit 1; }
echo "  ✓ names the unregistered product, and only that one"

GAPS="$(missing "$HERE/apps.conf" "$HERE/app-secrets.sh")"
if [ -n "$GAPS" ]; then
  echo "  ✗ products with accounts but no shared sign-in:" >&2
  sed 's/^/      /' <<< "$GAPS" >&2
  cat >&2 <<'HOW'
    Register each one, three rows:
      bitbaum/heteronymous    lib/clients.ts                  { id, name, origin }
      bitbaum/orangecat  scripts/oauth/client-specs.ts   its OrangeCat client
      here               app-secrets.sh                  morulia|SIGNIN_CLIENT_SECRET_<ID>|pair:<app>:SIGNIN_CLIENT_SECRET
                                                         <app>|ORANGECAT_OAUTH_CLIENT|oc-client:<id>
    then run the App secrets workflow: ensure morulia, signin-on <app>, ensure <app>, lightning-on <app>.
HOW
  exit 1
fi
echo "  ✓ every product with accounts has the shared sign-in"
