#!/usr/bin/env bash
# The sites engine's keep-ask Caddy block (install-sites-caddy.sh --keep-ask):
# every address explicit, nothing on demand, and the global ask never touched.
# No box, no Caddy. Run: bash scripts/hetzner/test-sites-caddy-keep-ask.sh
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
SCRIPT="$HERE/install-sites-caddy.sh"
PASSED=0
fail() { echo "  ✗ $1" >&2; exit 1; }
ok()   { PASSED=$((PASSED + 1)); echo "  ✓ $1"; }

echo
echo "the block names every address and asks nobody"
out=$(bash "$SCRIPT" --print-keep-ask demo.orangecat.ch Baeckerei.CH sites.orangecat.ch 2>&1); code=$?
[ "$code" = 0 ] || fail "good hosts must render (exit $code): $out"
grep -qx "sites.orangecat.ch {" <<<"$out" || fail "the preview host has its own block"
grep -qx "demo.orangecat.ch, baeckerei.ch {" <<<"$out" || fail "named hosts, lower-cased, preview host not repeated"
grep -q "on_demand" <<<"$out" && fail "nothing may be on demand: that would consult the global ask"
grep -E '^[^#].*\{$' <<<"$out" | grep -qE '\*|https://' && fail "no wildcard or https:// catch-all address"
grep -q "reverse_proxy 127.0.0.1:4042" <<<"$out" || fail "everything goes to the engine on :4042"
grep -q "respond @sites_internal 404" <<<"$out" || fail "/_sites/ask stays loopback-only"
ok "explicit addresses only, to :4042, ask route closed"

only=$(bash "$SCRIPT" --print-keep-ask 2>&1)
[ "$(grep -cE '^[a-z0-9].*\{$' <<<"$only")" = 1 ] || fail "no hosts: only the preview block"
ok "with no hosts it serves the preview address alone"

echo
echo "it refuses what would widen the block"
for bad in '*.orangecat.ch' 'https://x.ch' 'x.ch {' '' 'nodot' '-x.ch'; do
  bash "$SCRIPT" --print-keep-ask ok.orangecat.ch "$bad" >/dev/null 2>&1 && fail "accepted '$bad'"
done
ok "wildcards, schemes, braces, empty and non-hostnames are refused"

echo
echo "the keep-ask path exits before the ask swap"
keep=$(grep -n 'if \[ "$KEEP" = 1 \]; then' "$SCRIPT" | head -1 | cut -d: -f1)
swap=$(grep -n 'sed -i -E "s#\^(\\s\*ask' "$SCRIPT" | head -1 | cut -d: -f1)
[ -n "$keep" ] && [ -n "$swap" ] || fail "could not find the keep-ask branch ($keep) or the ask swap ($swap)"
[ "$keep" -lt "$swap" ] || fail "the keep-ask branch must come before the ask swap"
branch=$(sed -n "${keep},\$p" "$SCRIPT" | awk 'NR>1 && /^fi$/ {exit} {print}')
grep -q 'exit 0' <<<"$branch" || fail "the keep-ask branch must exit"
grep -q 'sed -i' <<<"$branch" && fail "the keep-ask branch must not edit any file in place"
grep -q 'sha256sum "$CADDYFILE"' <<<"$branch" || fail "it must prove the Caddyfile unchanged"
ok "branch precedes the swap, always exits, never sed -i, checks the Caddyfile hash"

bash "$SCRIPT" >/dev/null 2>&1; code=$?
[ "$code" = 2 ] || fail "no arguments must refuse (exit 2), not swap the global ask (got $code)"
ok "a bare run refuses: swapping the global ask takes --swap-ask"

echo
echo "sites-caddy-keep-ask: $PASSED passed"
