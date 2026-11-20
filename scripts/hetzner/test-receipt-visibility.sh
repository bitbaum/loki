#!/usr/bin/env bash
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

unset GITHUB_EVENT_PATH
mkdir -p "$tmp/bin"
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "${GH_REPLY:-}" > "$GH_CALL_LOG"
[[ "${GH_FAIL:-0}" == 0 ]] || exit 1
printf '%s' "${GH_REPLY:-}"
GH
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" GH_CALL_LOG="$tmp/gh-call"

run() {
  : > "$tmp/output"
  GITHUB_OUTPUT="$tmp/output" "$here/receipt-visibility.sh" "$@"
}

run public bitbaum/kivvi >/dev/null
[[ $(cat "$tmp/output") == 'public=true' ]]
[[ ! -f "$tmp/gh-call" ]]

run private bitbaum/internal >/dev/null
[[ $(cat "$tmp/output") == 'public=false' ]]
[[ ! -f "$tmp/gh-call" ]]

export GH_REPLY=false
run auto bitbaum/kivvi >/dev/null
[[ $(cat "$tmp/output") == 'public=true' ]]
[[ $(cat "$tmp/gh-call") == false ]]

export GH_REPLY=true
run auto bitbaum/internal >/dev/null
[[ $(cat "$tmp/output") == 'public=false' ]]

export GH_REPLY=''
if run auto bitbaum/kivvi >/dev/null 2>&1; then
  echo 'unknown visibility unexpectedly succeeded' >&2
  exit 1
fi
[[ ! -s "$tmp/output" ]]

if run sometimes bitbaum/kivvi >/dev/null 2>&1; then
  echo 'invalid visibility unexpectedly succeeded' >&2
  exit 1
fi

# A real workflow event remains authoritative while the API is rate-limited.
export GITHUB_EVENT_PATH="$tmp/event.json" GH_FAIL=1
for private in false true; do
  printf '{"repository":{"full_name":"Bitbaum/Kivvi","private":%s}}\n' "$private" > "$GITHUB_EVENT_PATH"
  rm -f "$tmp/gh-call"
  run auto bitbaum/kivvi >/dev/null
  expected=true; [[ "$private" == false ]] || expected=false
  [[ $(cat "$tmp/output") == "public=$expected" ]]
  [[ ! -f "$tmp/gh-call" ]]
done

# No other repo's visibility, string "false", or corrupt event can grant public scope.
for payload in \
  '{"repository":{"full_name":"bitbaum/other","private":false}}' \
  '{"repository":{"full_name":"bitbaum/kivvi","private":"false"}}' \
  '{"repository":{"full_name":"bitbaum/kivvi"}}' \
  '{"repository":{"private":false}}' \
  'not json'; do
  printf '%s\n' "$payload" > "$GITHUB_EVENT_PATH"
  rm -f "$tmp/gh-call"
  if run auto bitbaum/kivvi >/dev/null 2>&1; then
    echo 'unestablished event visibility unexpectedly succeeded' >&2
    exit 1
  fi
  [[ ! -s "$tmp/output" ]]
  [[ -f "$tmp/gh-call" ]]
done

# The dedicated deploy must use the same resolver as reusable deployments.
workflow="$here/../../.github/workflows/deploy.yml"
rg -q 'bash scripts/hetzner/receipt-visibility.sh auto' "$workflow"
rg -q 'steps.receipt_scope.outputs.public' "$workflow"

echo 'receipt-visibility: event metadata, rate-limited API, scope mismatch and fail-closed cases passed'
