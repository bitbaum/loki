#!/usr/bin/env bash
#
# Proves that the packaged Linux app can open a terminal, on this system and
# on older ones.
#
#   desktop/scripts/ci-linux-native.sh <dist/linux-unpacked>
#
# node-pty is compiled where the app is built, and a file compiled on a newer
# Linux does not load on an older one. When GitHub moved `ubuntu-latest` to
# 26.04, every published Linux app lost its terminals on Ubuntu 24.04 (0.8.99
# and 0.8.100, found by the new-user walk on 25 Dec 2026). Nothing had opened
# a terminal in the app as it was packaged.

set -euo pipefail

app="$(cd "${1:?usage: $0 <linux-unpacked>}" && pwd)"
# Ubuntu 22.04's: the oldest system Loki Desktop is offered for.
max_glibc=2.35
max_glibcxx=3.4.30

found=0
while IFS= read -r file; do
  found=1
  for want in "GLIBC $max_glibc" "GLIBCXX $max_glibcxx"; do
    read -r name max <<<"$want"
    needs="$(grep -aoE "${name}_[0-9]+(\.[0-9]+)+" "$file" | sed "s/^${name}_//" | sort -Vu | tail -1 || true)"
    [ -n "$needs" ] || continue
    echo "$(basename "$file"): $name $needs (at most $max)"
    if [ "$(printf '%s\n%s\n' "$needs" "$max" | sort -V | tail -1)" != "$max" ]; then
      echo "::error::$(basename "$file") needs $name $needs, so it does not load on Ubuntu 22.04. Build on an older image." >&2
      exit 1
    fi
  done
done < <(find "$app/resources/app.asar.unpacked" -name '*.node' -path '*Release*')
if [ "$found" = 0 ]; then
  echo "::error::no compiled terminal part (pty.node) in the packaged app" >&2
  exit 1
fi

said="$(ELECTRON_RUN_AS_NODE=1 "$app/loki-desktop-bin" -e '
  const pty = require(process.argv[1]);
  const p = pty.spawn("/bin/sh", ["-c", "echo terminal-$((40 + 2))"], {});
  let out = "";
  p.onData((d) => (out += d));
  p.onExit(() => setTimeout(() => { console.log(out.trim()); process.exit(0); }, 200));
  setTimeout(() => process.exit(1), 10000);
' "$app/resources/app.asar.unpacked/node_modules/node-pty")"
[ "$said" = "terminal-42" ] || { echo "::error::the packaged app could not open a terminal: $said" >&2; exit 1; }
echo "the packaged app opens a terminal"

want="$(node -p "require('$(cd "$(dirname "$0")/.." && pwd)/package.json').version")"
said="$(env -u DISPLAY -u WAYLAND_DISPLAY timeout 10 "$app/loki-desktop" --version || true)"
[ "$said" = "$want" ] || { echo "::error::loki-desktop --version said '$said', not $want" >&2; exit 1; }
echo "loki-desktop --version prints $want"
