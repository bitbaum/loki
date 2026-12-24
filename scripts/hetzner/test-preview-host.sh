#!/usr/bin/env bash
# A prospect preview's own address: the vhost rule (lib.sh preview_vhost) and
# attach-preview-host.sh --dry-run. No box, no DNS.
# Run: bash scripts/hetzner/test-preview-host.sh
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
PASSED=0
fail() { echo "  ✗ $1" >&2; exit 1; }
ok()   { PASSED=$((PASSED + 1)); echo "  ✓ $1"; }
# shellcheck source=lib.sh
source "$HERE/lib.sh"
set +e

echo
echo "the vhost makes the preview the whole of its host"
out=$(preview_vhost francesco francesco.orangecat.ch 4002)
head -1 <<<"$out" | grep -qx "francesco.orangecat.ch {" || fail "serves exactly its own host: $(head -1 <<<"$out")"
grep -q "rewrite @previewroot /p/francesco/index.html" <<<"$out" || fail "'/' must open the entry file, not the bare folder"
grep -q "rewrite @previewrest /p/francesco{uri}" <<<"$out" || fail "every other path moves under /p/<label>"
grep -q "@previewrest not path /p/francesco/\*" <<<"$out" || fail "an already-rewritten path must not be rewritten twice"
grep -q "header_up X-Preview-Root 1" <<<"$out" || fail "Loki must be told the preview is the root"
grep -q "lb_try_duration" <<<"$out" || fail "a deploy must not be an outage (verify.sh asserts this)"
grep -q "redir " <<<"$out" && fail "a preview host must not redirect"
ok "root, rest, root header and restart rule are all present"

echo
echo "attach-preview-host.sh --dry-run"
dry=$(bash "$HERE/attach-preview-host.sh" francesco --dry-run 2>&1); code=$?
[ "$code" = 0 ] || fail "a good label must pass (exit $code): $dry"
tail -1 <<<"$dry" | grep -qx "LIVE_URL=https://francesco.orangecat.ch/" || fail "last line is LIVE_URL: $(tail -1 <<<"$dry")"
ok "prints the vhost and LIVE_URL, changes nothing"

for bad in "Bar" "-bar" "bar-" "ba r" "a.b" "loki" "www" "p"; do
  out=$(bash "$HERE/attach-preview-host.sh" "$bad" --dry-run 2>&1); rc=$?
  { [ "$rc" = 1 ] || [ "$rc" = 2 ]; } || fail "'$bad' must be refused: $out"
done
ok "malformed and reserved labels are refused"

first=$(grep -v '^#' "$HERE/apps.conf" | grep . | head -1 | cut -d'|' -f3 | cut -d, -f1)
if [[ "$first" == *.orangecat.ch ]]; then
  out=$(bash "$HERE/attach-preview-host.sh" "${first%.orangecat.ch}" --dry-run 2>&1); [ $? = 1 ] || fail "a registered host must be refused: $out"
  ok "a host the register already serves is refused"
fi

echo
echo "a folder site on its owner's domain"
own() { HETZNER_IP=10.0.0.1 FAKE_DNS="$DNS" bash "$HERE/attach-preview-host.sh" francesco "$@" --dry-run 2>&1; }
DNS="tarallo.ch A 10.0.0.1"
out=$(own --domain Tarallo.ch); rc=$?
[ "$rc" = 0 ] || fail "a domain that points here is taken (exit $rc): $out"
[ "$(sed -n 1p <<<"$out")" = "# own-domain tarallo.ch" ] || fail "the first line remembers it: $(head -1 <<<"$out")"
[ "$(sed -n 2p <<<"$out")" = "tarallo.ch {" ] || fail "the domain is served: $(sed -n 2p <<<"$out")"
grep -qx "  redir https://tarallo.ch{uri} 308" <<<"$out" || fail "the free address forwards: $out"
tail -1 <<<"$out" | grep -qx "LIVE_URL=https://tarallo.ch/" || fail "LIVE_URL is the domain"
DNS=$'tarallo.ch A 10.0.0.1\nwww.tarallo.ch A 10.0.0.1'
sed -n 2p <<<"$(own --domain tarallo.ch)" | grep -qx "tarallo.ch, www.tarallo.ch {" || fail "www comes along when it points here"
ok "served, remembered, and the free address forwards to it"
DNS="tarallo.ch A 192.0.2.9"; own --domain tarallo.ch >/dev/null; [ $? = 3 ] || fail "a domain pointing elsewhere is exit 3"
DNS=""; own --domain tarallo.ch >/dev/null; [ $? = 3 ] || fail "a domain with no address is exit 3"
own --domain shop.orangecat.ch >/dev/null; [ $? = 1 ] || fail "a free address is not an own domain"
own --domain 'a.ch;reboot' >/dev/null; [ $? = 1 ] || fail "only a domain name is taken"
taken=$(grep -v '^#' "$HERE/apps.conf" | cut -d'|' -f3 | tr ',' '\n' | grep '\.' | grep -v 'orangecat\.ch$' | head -1)
if [ -n "$taken" ]; then
  DNS="$taken A 10.0.0.1"; own --domain "$taken" >/dev/null; [ $? = 1 ] || fail "a registered site's domain is refused: $taken"
fi
ok "refused: elsewhere, nowhere, free, malformed, another site's"
export FAKE_OWN="tarallo.ch www.tarallo.ch"
sed -n 2p <<<"$(own)" | grep -qx "tarallo.ch, www.tarallo.ch {" || fail "the six-hourly heal must not undo the domain"
out=$(own --free); head -1 <<<"$out" | grep -qx "francesco.orangecat.ch {" || fail "--free goes back: $out"
grep -q "redir " <<<"$out" && fail "--free leaves no redirect"
unset FAKE_OWN
ok "a plain run keeps the domain, --free gives it back"

echo
echo "an address must answer, not just be attached"
bash -n "$HERE/ensure-preview.sh" || fail "ensure-preview.sh must parse"
bash -n "$HERE/preview-create-on-box.sh" || fail "preview-create-on-box.sh must parse"
usage=$(bash "$HERE/ensure-preview.sh" bogus 2>&1); [ $? = 2 ] || fail "an unknown mode is a usage error: $usage"
grep -q "ERR_SSL_PROTOCOL_ERROR\|does not answer over HTTPS" "$HERE/ensure-preview.sh" || fail "the ensure script must fail when the host does not answer"
grep -q "cron:" "$HERE/../../.github/workflows/previews.yml" || fail "heal must run on a clock"
grep -q "add-mask::\$CODE" "$HERE/../../.github/workflows/previews.yml" || fail "a code given to the workflow must be masked in the logs"
grep -q 'echo.*\$CODE' "$HERE/preview-create-on-box.sh" && fail "the box script must never echo the code"
grep -q 'accessCode' "$HERE/preview-create-on-box.sh" || fail "the box script must mask the access code in the answer it prints"
ok "ensure/heal parse, fail loudly, run on a clock, and never print a code"

echo
echo "the owner's view can be checked without printing the key to it"
bash -n "$HERE/preview-check-on-box.sh" || fail "preview-check-on-box.sh must parse"
grep -q 'echo.*\$cookie' "$HERE/preview-check-on-box.sh" && fail "the check script must never echo the cookie"
grep -qE 'echo.*\$reply|cat "\$reply"|head -c.*\$reply' "$HERE/preview-check-on-box.sh" && fail "the check script must never print the app's answer (it carries the cookie)"
grep -q '_loki/before-after' "$HERE/preview-check-on-box.sh" || fail "the check must open the before-and-after tour"
grep -q '^website)' "$HERE/ensure-preview.sh" || fail "ensure-preview.sh must run the /change path (website mode)"
grep -q '^check)' "$HERE/ensure-preview.sh" || fail "ensure-preview.sh must open a preview as its owner (check mode)"
ok "website and check modes exist, open the tour, and keep the cookie off the log"

echo
echo "preview-host: $PASSED passed"
