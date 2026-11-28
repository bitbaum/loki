#!/usr/bin/env bash
#
# Route the sites engine's addresses through Caddy (ADR-0001 D3, build step 5).
# Runs ON the box as a user with sudo.
#
#   install-sites-caddy.sh            install sites.caddy and point Caddy's ask at the engine
#   install-sites-caddy.sh --dry-run  check everything, change nothing
#   install-sites-caddy.sh --undo     restore the previous Caddyfile and remove the block
#
# Caddy has ONE global on-demand `ask`. Today it is hirnli's tenant check; the
# engine's /_sites/ask answers for published sites and forwards every other
# name to that same check. So before switching, this asks both about every
# host in hirnli's org_domains (plus two names nobody holds) and refuses to
# switch if the engine would refuse a name the current ask approves.
#
# Order matters and is fixed: engine answering → parity → install the block
# → swap the ask → `caddy validate` → reload. A validate failure restores the
# backup and reloads nothing.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
SRC="$HERE/sites.caddy"
CADDYFILE=/etc/caddy/Caddyfile
BLOCK=/etc/caddy/apps.d/zz-sites.caddy
ENGINE=http://127.0.0.1:4042
NEW_ASK="$ENGINE/_sites/ask"
BACKUP="$CADDYFILE.bak-before-sites"

DRY=0; UNDO=0
case "${1:-}" in
  --dry-run) DRY=1 ;;
  --undo) UNDO=1 ;;
  "") ;;
  *) echo "usage: install-sites-caddy.sh [--dry-run|--undo]" >&2; exit 2 ;;
esac

reload() {
  sudo caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null
  sudo systemctl reload caddy
}

if [ "$UNDO" = 1 ]; then
  [ -f "$BACKUP" ] || { echo "no backup at $BACKUP — nothing to undo" >&2; exit 1; }
  sudo cp "$BACKUP" "$CADDYFILE"
  sudo rm -f "$BLOCK"
  reload
  echo "restored $CADDYFILE and removed $BLOCK"
  exit 0
fi

[ -f "$SRC" ] || { echo "missing $SRC" >&2; exit 1; }
OLD_ASK=$(sudo grep -oP '^\s*ask\s+\K\S+' "$CADDYFILE" | head -1 || true)
[ -n "$OLD_ASK" ] || { echo "no ask in $CADDYFILE — refusing to guess" >&2; exit 1; }
echo "current ask: $OLD_ASK"

# 1. The engine answers.
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$ENGINE/" || true)
[ "$code" = 200 ] || { echo "the engine does not answer on $ENGINE (http $code) — deploy it first" >&2; exit 1; }

# 2. Parity: every name the current ask approves, the engine's ask approves too.
if [ "$OLD_ASK" != "$NEW_ASK" ]; then
  hosts=$(sudo -u postgres psql -d hirnli -Atc "select host from org_domains" 2>/dev/null || true)
  hosts="$hosts
nobody-$(date +%s).orangecat.ch
example.com"
  bad=0; n=0
  while read -r h; do
    [ -n "$h" ] || continue
    n=$((n + 1))
    o=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$OLD_ASK?domain=$h" || true)
    e=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$NEW_ASK?domain=$h" || true)
    if [ "$o" = 200 ] && [ "$e" != 200 ]; then echo "  PARITY: $h old=$o engine=$e"; bad=$((bad + 1)); fi
  done <<<"$hosts"
  [ "$bad" = 0 ] || { echo "$bad name(s) the current ask approves would be refused — not switching" >&2; exit 1; }
  echo "parity: $n name(s) checked, none lost"
fi

if [ "$DRY" = 1 ]; then
  echo "dry run: would install $BLOCK and set ask to $NEW_ASK"
  exit 0
fi

# 3. Install, swap, validate, reload — or restore.
[ -f "$BACKUP" ] || sudo cp "$CADDYFILE" "$BACKUP"
sudo cp "$CADDYFILE" "$CADDYFILE.tmp-before-sites-install"
sudo install -m 0644 "$SRC" "$BLOCK"
sudo sed -i -E "s#^(\s*ask\s+)\S+#\1$NEW_ASK#" "$CADDYFILE"
if ! reload; then
  echo "caddy validate failed — restoring" >&2
  sudo cp "$CADDYFILE.tmp-before-sites-install" "$CADDYFILE"
  sudo rm -f "$BLOCK"
  exit 1
fi
sudo rm -f "$CADDYFILE.tmp-before-sites-install"
echo "installed $BLOCK; ask is now $NEW_ASK (undo: install-sites-caddy.sh --undo)"
