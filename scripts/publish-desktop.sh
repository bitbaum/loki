#!/usr/bin/env bash
# Mirror a verified complete GitHub release to the public download origin.
# bash scripts/publish-desktop.sh --release-json /path/to/release.json
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOST="${LOKI_HOST:-ubuntu@167.233.22.31}"
DEST="${LOKI_DESKTOP_RELEASES_DIR:-/opt/loki/desktop-releases}"
DIST="$HERE/desktop/dist"
ORIGIN="https://loki.orangecat.ch"
SCHEMA="$HERE/scripts/desktop-release-assets.mjs"

version="$(node -p "require(process.argv[1]).version" "$HERE/desktop/package.json")"
[ "${1:-}" = "--release-json" ] || { echo "Usage: $0 --release-json FILE"; exit 2; }
release_json="${2:?Provide the GitHub release JSON}"
node "$SCHEMA" verify available "$release_json" "$DIST"
release_version="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1])).tag_name.replace(/^(loki-desktop-v|fleet-runner-v)/, '')" "$release_json")"
if [ "${RECONCILE_DESKTOP:-}" = "1" ]; then
  version="$release_version"
else
  [ "$release_version" = "$version" ] || { echo "Release version differs from the checkout"; exit 1; }
fi

file_list="$(node "$SCHEMA" files available "$release_json")"
manifest_list="$(node "$SCHEMA" manifests available "$release_json")"
mapfile -t files <<< "$file_list"
mapfile -t manifests <<< "$manifest_list"
for f in "${files[@]}"; do
  [ -s "$DIST/$f" ] || { echo "Missing or empty: $DIST/$f"; exit 1; }
done

for f in "${manifests[@]}"; do
  grep -qx "version: $version" "$DIST/$f" || { echo "$f is not for $version"; exit 1; }
  status="$(curl -sS --max-time 15 -w '%{http_code}' -o /dev/null "$ORIGIN/download/desktop/$f")"
  case "$status" in
    200)
      live="$(curl -fsS --max-time 15 "$ORIGIN/download/desktop/$f" | sed -n 's/^version: *//p')"
      [[ "$live" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Invalid live version in $f"; exit 1; }
      [ "$(printf '%s\n%s\n' "$live" "$version" | sort -V | tail -1)" = "$version" ] ||
        { echo "Refusing to replace $f ($live) with $version"; exit 1; }
      ;;
    404) ;;
    *) echo "Could not verify the current $f (HTTP $status)"; exit 1 ;;
  esac
done

# Transfer every file before switching any public name. The release workflow
# serializes the serving job across tags. Update manifests go last.
stage=".$version-$$"
ssh -o BatchMode=yes "$HOST" "mkdir -p '$DEST/$stage'"
paths=()
for f in "${files[@]}"; do paths+=("$DIST/$f"); done
rsync -a -- "${paths[@]}" "$HOST:$DEST/$stage/"
ssh -o BatchMode=yes "$HOST" bash -s -- "$DEST" "$stage" "${files[@]}" <<'REMOTE'
set -euo pipefail
cd "$1"
stage="$2"
shift 2
for file do mv -f -- "$stage/$file" "$file"; done
rmdir -- "$stage"
REMOTE

node "$SCHEMA" live available "$release_json" "$ORIGIN"
