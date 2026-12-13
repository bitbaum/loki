#!/usr/bin/env bash
# publish-desktop.sh — publish a Loki Desktop release from this checkout.
#
# Builds the Linux installers (AppImage + .deb) and copies them, with
# electron-updater's latest-linux.yml, to the folder Loki serves at
# https://loki.orangecat.ch/download/desktop/ (src/lib/desktop-releases.ts).
# From there the download page links them, every installed Loki Desktop's
# updater finds them, and every machine's daily timer installs them
# (scripts/install-fleet-runner.sh) — newer versions only.
#
# The manifest goes last, so no machine sees a version whose installer is
# not there yet. macOS and Windows builds need their own machines (signing);
# their files go in the same folder when they exist.
#
#   bash scripts/publish-desktop.sh            # build + publish
#   bash scripts/publish-desktop.sh --no-build # publish desktop/dist as built
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOST="${LOKI_HOST:-ubuntu@167.233.22.31}"
DEST="${LOKI_DESKTOP_RELEASES_DIR:-/opt/loki/desktop-releases}"
DIST="$HERE/desktop/dist"
FILES=(Fleet-Runner-linux-x86_64.AppImage Fleet-Runner-linux-amd64.deb)

version="$(node -p "require('$HERE/desktop/package.json').version")"
if [ "${1:-}" != "--no-build" ]; then
  echo "→ building Loki Desktop $version (Linux)"
  (cd "$HERE/desktop" && pnpm run dist:linux)
fi
for f in "${FILES[@]}" latest-linux.yml; do
  [ -f "$DIST/$f" ] || { echo "✗ missing $DIST/$f — build first"; exit 1; }
done
grep -q "^version: $version\$" "$DIST/latest-linux.yml" ||
  { echo "✗ latest-linux.yml is not for $version — rebuild"; exit 1; }

live="$(curl -fsS --max-time 10 https://loki.orangecat.ch/download/desktop/latest-linux.yml 2>/dev/null |
  sed -n 's/^version: *//p' || true)"
echo "→ publishing $version (live: ${live:-none})"

ssh -o BatchMode=yes "$HOST" "mkdir -p '$DEST'"
# Installers first, under a temporary name, then renamed: a download never
# sees half a file.
for f in "${FILES[@]}"; do
  rsync -a --partial "$DIST/$f" "$HOST:$DEST/.$f.new"
  ssh -o BatchMode=yes "$HOST" "mv -f '$DEST/.$f.new' '$DEST/$f'"
done
rsync -a "$DIST/latest-linux.yml" "$HOST:$DEST/.latest-linux.yml.new"
ssh -o BatchMode=yes "$HOST" "mv -f '$DEST/.latest-linux.yml.new' '$DEST/latest-linux.yml'"

got="$(curl -fsS --max-time 10 https://loki.orangecat.ch/download/desktop/latest-linux.yml |
  sed -n 's/^version: *//p')"
[ "$got" = "$version" ] || { echo "✗ Loki serves $got, not $version"; exit 1; }
echo "✓ Loki Desktop $version is published: https://loki.orangecat.ch/download"
