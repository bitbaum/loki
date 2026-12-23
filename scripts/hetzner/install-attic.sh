#!/usr/bin/env bash
#
# Install or update Tlonix's binary cache ON THE BOX (Attic, in Docker, behind
# Caddy at tlonix-cache.orangecat.ch). Idempotent. Run by the Attic workflow,
# which copies scripts/hetzner/attic/* next to this script.
#
# Once each, never printed, never replaced:
#   - the server's token signing key (/opt/attic/env)
#   - the cache `tlonix` (public: anyone may download; pushing needs a token)
# Every run: the config, the unit, the Caddy block (validated before reload),
# a restart, and a health check. It prints the cache's PUBLIC key (what a
# Tlonix machine trusts), never a token.
#
#   install-attic.sh            install / update
#   install-attic.sh push-token print a push-only token for CI on stdout
#                               (the workflow pipes it into a repository
#                               secret; it is never echoed)
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIR=/opt/attic
IMAGE=ghcr.io/zhaofengli/attic@sha256:18574aba70fc89d2b695273fbe2e7b2f8ad7e8e786b4cc535124fbe14bada1d0
URL=http://127.0.0.1:8091
# atticd answers only requests addressed to its own name (allowed-hosts).
HOST=tlonix-cache.orangecat.ch
api() { curl -fsS -H "Host: $HOST" "$@"; }

adm() { sudo docker run --rm --env-file "$DIR/env" -v "$DIR:/data" --entrypoint /bin/atticadm "$IMAGE" -f /data/server.toml "$@"; }

if [ "${1:-}" = push-token ]; then
  adm make-token --sub tlonix-ci --validity '5y' --pull tlonix --push tlonix
  exit 0
fi

sudo mkdir -p "$DIR/storage"
sudo chown -R ubuntu:ubuntu "$DIR"
if [ ! -s "$DIR/env" ]; then
  umask 077
  printf 'ATTIC_SERVER_TOKEN_RS256_SECRET_BASE64=%s\n' "$(openssl genrsa -traditional 4096 2>/dev/null | base64 -w0)" > "$DIR/env"
  echo "made the token signing key"
fi
cp "$SRC/server.toml" "$DIR/server.toml"

sudo docker pull -q "$IMAGE" >/dev/null
sudo cp "$SRC/tlonix-attic.service" /etc/systemd/system/tlonix-attic.service
sudo systemctl daemon-reload
sudo systemctl enable --now tlonix-attic.service >/dev/null
sudo systemctl restart tlonix-attic.service

up() { [ "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $HOST" "$URL/_api/v1/cache-config/tlonix")" != 000 ]; }
for _ in $(seq 1 30); do up && break; sleep 1; done
up || { echo "atticd did not answer" >&2; sudo journalctl -u tlonix-attic -n 30 --no-pager >&2; exit 1; }

# The cache itself, once: public, signed by a key the server makes, and
# storing only what cache.nixos.org does not already serve.
admin="$(adm make-token --sub install --validity '10m' --create-cache tlonix --configure-cache tlonix --pull tlonix)"
if ! api -o /dev/null -H "Authorization: Bearer $admin" "$URL/_api/v1/cache-config/tlonix"; then
  api -X POST -H "Authorization: Bearer $admin" -H 'Content-Type: application/json' \
    -d '{"keypair":"Generate","is_public":true,"store_dir":"/nix/store","priority":41,"upstream_cache_key_names":["cache.nixos.org-1"]}' \
    "$URL/_api/v1/cache-config/tlonix" >/dev/null
  echo "made the cache tlonix"
fi
pub="$(api -H "Authorization: Bearer $admin" "$URL/_api/v1/cache-config/tlonix" | jq -r .public_key)"
unset admin

# Caddy: one block in apps.d, validated before the reload; a failure restores.
BLOCK=/etc/caddy/apps.d/tlonix-cache.caddy
backup="$(mktemp)"; sudo cp "$BLOCK" "$backup" 2>/dev/null || : > "$backup"
sudo cp "$SRC/attic.caddy" "$BLOCK"
if ! sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
  if [ -s "$backup" ]; then sudo cp "$backup" "$BLOCK"; else sudo rm -f "$BLOCK"; fi
  echo "refused: Caddy did not validate with the cache block" >&2; exit 1
fi
sudo systemctl reload caddy
rm -f "$backup"

echo "public key: $pub"
echo "substituter: https://tlonix-cache.orangecat.ch/tlonix"
