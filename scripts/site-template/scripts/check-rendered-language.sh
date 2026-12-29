#!/usr/bin/env bash
set -euo pipefail

server_log="$(mktemp)"
cp -R .next/static .next/standalone/.next/static
if [ -d public ]; then cp -R public .next/standalone/public; fi
HOSTNAME=127.0.0.1 PORT=3000 node .next/standalone/server.js > "$server_log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true; rm -f "$server_log"' EXIT

for attempt in $(seq 1 30); do
  if curl --fail --silent http://127.0.0.1:3000/ >/dev/null; then
    node scripts/check-rendered-language.mjs
    exit
  fi
  if ! kill -0 "$server" 2>/dev/null; then break; fi
  sleep 1
done
cat "$server_log"
exit 1
