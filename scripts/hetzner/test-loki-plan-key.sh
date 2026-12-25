#!/usr/bin/env bash
# loki-plan-key.sh against a throwaway env file: no ssh, no sudo, no restart,
# and a small stand-in for OpenRouter that knows one management key.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
good=sk-or-v1-goodgoodgoodgoodgoodgood
other=sk-or-v1-otherotherotherotherother
node -e '
const s = require("http").createServer((q, r) => {
  r.statusCode = q.headers.authorization === "Bearer " + process.argv[1] ? 200 : 401;
  r.end("{}");
}).listen(0, "127.0.0.1", () => require("fs").writeFileSync(process.argv[2], String(s.address().port)));
' "$good" "$tmp/port" & server=$!
trap 'kill $server 2>/dev/null || true; rm -rf "$tmp"' EXIT
for _ in $(seq 50); do [ -s "$tmp/port" ] && break; sleep 0.1; done
envf="$tmp/.env"
printf 'DATABASE_URL=postgres://a=b\nOPENROUTER_MANAGEMENT_KEY=\nGROQ_API_KEY=gsk_x\n' > "$envf"
cp "$envf" "$tmp/before"
run() { printf '%s\n' "$1" | LOKI_SWITCHES_LOCAL=1 BOX_LOKI_ENV="$envf" OPENROUTER_KEYS_URL="http://127.0.0.1:$(cat "$tmp/port")" bash "$here/loki-plan-key.sh" 2>&1; }
fail() { echo "✗ $*" >&2; exit 1; }

for bad in "" "hello" 'sk-or-v1-aaaaaaaaaaaaaaaaaaaaaa$(id)' "$other"; do
  run "$bad" >/dev/null && fail "refused: '$bad'"
  cmp -s "$envf" "$tmp/before" || fail "a refused key writes nothing"
done
out="$(run "  $good ")" || fail "a management key is taken: $out"
grep -q "$good" <<<"$out" && fail "the key was printed"
[ "$(grep -c '^OPENROUTER_MANAGEMENT_KEY=' "$envf")" = 1 ] || fail "exactly one line"
grep -qx "OPENROUTER_MANAGEMENT_KEY=$good" "$envf" || fail "the key is written"
grep -qx 'DATABASE_URL=postgres://a=b' "$envf" || fail "other lines are kept"
out="$(run "$good")"
grep -q "already so" <<<"$out" || fail "the same key twice changes nothing"
echo "loki-plan-key: ok"
