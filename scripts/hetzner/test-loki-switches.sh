#!/usr/bin/env bash
# loki-switches.sh against a throwaway env file: no ssh, no sudo, no restart.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
envf="$tmp/.env"
printf 'DATABASE_URL=postgres://secret-value\nGROQ_API_KEY=gsk_secret_value\nLOKI_SIGNUPS_OPEN=1\n' > "$envf"
run() { LOKI_SWITCHES_LOCAL=1 BOX_LOKI_ENV="$envf" bash "$here/loki-switches.sh" "$@"; }
fail() { echo "✗ $*" >&2; exit 1; }

out="$(run show)"
grep -q "signups: closed" <<<"$out" || fail "'1' is not open: only the exact value is"
grep -q "GROQ_API_KEY: set" <<<"$out" || fail "a set name reads as set"
grep -q "LOKI_OPERATOR_USER_ID: not set" <<<"$out" || fail "a missing name reads as not set"
grep -q "secret" <<<"$out" && fail "a value was printed"

out="$(run open signups)"
grep -q "signups: OPEN" <<<"$out" || fail "open opens"
[ "$(grep -c '^LOKI_SIGNUPS_OPEN=' "$envf")" = 1 ] || fail "exactly one line after open"
grep -qx 'LOKI_SIGNUPS_OPEN=true' "$envf" || fail "the exact on-value is written"
grep -qx 'DATABASE_URL=postgres://secret-value' "$envf" || fail "other lines are kept byte for byte"
grep -q "secret" <<<"$out" && fail "a value was printed"
out="$(run open signups)"
grep -q "already so" <<<"$out" || fail "opening twice changes nothing"

out="$(run close signups)"
grep -q "signups: closed" <<<"$out" || fail "close closes"
grep -q '^LOKI_SIGNUPS_OPEN=' "$envf" && fail "closed is the line removed"

for pair in payments:LOKI_PAYMENTS_OPEN marketplace:LOKI_MARKETPLACE_OPEN sales:LOKI_COMPUTE_SALES_OPEN sharing:LOKI_COMPUTER_SHARING; do
  out="$(run open "${pair%%:*}")"
  grep -q "^${pair%%:*}: OPEN" <<<"$out" || fail "${pair%%:*} opens"
  grep -qx "${pair##*:}=1" "$envf" || fail "${pair##*:}=1 is written"
  run close "${pair%%:*}" >/dev/null
  grep -q "^${pair##*:}=" "$envf" && fail "${pair%%:*} closes"
done

run open secrets >/dev/null 2>&1 && fail "a switch off the list is refused"
run open 'signups|X|y' >/dev/null 2>&1 && fail "a crafted name is refused"
run flip signups >/dev/null 2>&1 && fail "an unknown action is refused"
grep -qx 'GROQ_API_KEY=gsk_secret_value' "$envf" || fail "refusals write nothing"
echo "loki-switches: ok"
