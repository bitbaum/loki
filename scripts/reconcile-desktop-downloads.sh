#!/usr/bin/env bash
# Serve the newest published stable Loki Desktop release when the site is behind.
# Does not rebuild and does not move tags. Safe to run again.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ORIGIN="${LOKI_DOWNLOAD_ORIGIN:-https://loki.orangecat.ch}"
SCHEMA="$HERE/scripts/desktop-release-assets.mjs"
RELEASE_JSON="${1:-}"

if [ -z "$RELEASE_JSON" ]; then
  RELEASE_JSON="$(mktemp)"
  gh api repos/bitbaum/loki-releases/releases/latest > "$RELEASE_JSON"
fi

version="$(node "$SCHEMA" version available "$RELEASE_JSON")"
live="$(curl -fsS --max-time 20 "$ORIGIN/download/desktop/latest-linux.yml" | sed -n 's/^version: *//p' | head -n 1 || true)"

newer() {
  [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -1)" = "$1" ] && [ "$1" != "$2" ]
}

if [ -n "$live" ] && ! newer "$version" "$live"; then
  echo "Loki already serves $live; published release is $version."
else
  echo "Loki serves ${live:-nothing}; publishing $version from the existing release."
  tag="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1])).tag_name" "$RELEASE_JSON")"
  mkdir -p "$HERE/desktop/dist"
  files="$(node "$SCHEMA" files available "$RELEASE_JSON")"
  args=()
  while IFS= read -r file; do args+=(-p "$file"); done <<< "$files"
  gh release download "$tag" -R bitbaum/loki-releases -D "$HERE/desktop/dist" --clobber "${args[@]}"
  RECONCILE_DESKTOP=1 bash "$HERE/scripts/publish-desktop.sh" --release-json "$RELEASE_JSON"
fi

node "$SCHEMA" live available "$RELEASE_JSON" "$ORIGIN"

deb="$(mktemp)"
curl -fsSL --max-time 60 -o "$deb" "$ORIGIN/download/desktop/Loki-Desktop-linux-amd64.deb"
package="$(dpkg-deb -f "$deb" Package)"
deb_version="$(dpkg-deb -f "$deb" Version)"
rm -f "$deb"
[ "$package" = "loki-desktop" ] || [ "$package" = "fleet-runner" ] || {
  echo "Served package is $package"
  exit 1
}
[ "$deb_version" = "$version" ] || {
  echo "Served .deb is $deb_version, expected $version"
  exit 1
}
echo "Loki serves $package $deb_version and the update manifests match."
