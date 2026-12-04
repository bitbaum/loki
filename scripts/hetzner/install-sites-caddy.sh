#!/usr/bin/env bash
#
# Route the sites engine's addresses through Caddy (ADR-0001 D3, build step 5).
# Runs ON the box as a user with sudo.
#
#   install-sites-caddy.sh --swap-ask install sites.caddy and point Caddy's ask at the engine
#                                     (changes the GLOBAL ask hirnli's certificates use:
#                                     only with the operator's explicit yes)
#   install-sites-caddy.sh --dry-run  check everything, change nothing
#   install-sites-caddy.sh --undo     restore the previous Caddyfile and remove the block
#
#   install-sites-caddy.sh --keep-ask [host ...]
#   install-sites-caddy.sh --print-keep-ask [host ...]
#       The interim mode: the global `ask` stays exactly as it is (it is
#       hirnli's, and hirnli's certificates depend on it). Installs a block for
#       the preview host plus each host named — published slugs
#       (<slug>.orangecat.ch) or verified own domains — as ordinary hostnames
#       with ordinary certificates: no on_demand, no wildcard, no https://
#       catch-all, so the ask is never consulted for them. Re-run with the full
#       list whenever a site is first published. The Caddyfile is never
#       written; the script checks it is byte-identical afterwards.
#       --print-keep-ask renders the block to stdout and touches nothing.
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

PREVIEW_HOST="${SITES_PREVIEW_HOST:-sites.orangecat.ch}"

# The keep-ask block: the engine snippet, the preview host, and each named host
# as an explicit address. Pure — prints to stdout, reads nothing on the box.
keep_ask_block() {
  local h list=""
  for h in "$@"; do
    h=$(printf '%s' "$h" | tr 'A-Z' 'a-z')
    case "$h" in
      *'*'* | https://* | http://* | *' '* | *'{'* | *'}'* | '')
        echo "refusing host '$h': name one hostname, no wildcard or scheme" >&2
        return 1
        ;;
    esac
    printf '%s' "$h" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' \
      || { echo "refusing host '$h': not a hostname" >&2; return 1; }
    [ "$h" = "$PREVIEW_HOST" ] && continue
    list="${list:+$list, }$h"
  done
  cat <<BLOCK
# The sites engine, keep-ask mode (install-sites-caddy.sh --keep-ask).
# Generated — edit install-sites-caddy.sh, never this file on the box.
# Every address is explicit, so each gets an ordinary certificate and the
# global on-demand ask (hirnli's) is never consulted for them.

(sites_engine) {
	import access_log
	encode zstd gzip
	@sites_internal path /_sites/ask /_sites/ask/*
	respond @sites_internal 404
	reverse_proxy 127.0.0.1:4042 {
		flush_interval -1
		lb_try_duration 20s
		lb_try_interval 250ms
	}
}

# Unpublished versions: https://$PREVIEW_HOST/<site id>/…, never indexed.
$PREVIEW_HOST {
	import sites_engine
}
BLOCK
  if [ -n "$list" ]; then
    cat <<BLOCK

# Published sites and verified own domains, one name each.
$list {
	import sites_engine
}
BLOCK
  fi
}

DRY=0; UNDO=0; KEEP=0
case "${1:-}" in
  --dry-run) DRY=1 ;;
  --undo) UNDO=1 ;;
  --print-keep-ask) shift; keep_ask_block "$@"; exit $? ;;
  --keep-ask) KEEP=1; shift ;;
  --swap-ask) ;;
  "")
    echo "install-sites-caddy.sh: name a mode. --keep-ask [host ...] leaves the global ask alone;" >&2
    echo "  --swap-ask points the global ask at the engine (hirnli's certificates depend on it)." >&2
    exit 2
    ;;
  *) echo "usage: install-sites-caddy.sh [--swap-ask|--dry-run|--undo|--keep-ask [host ...]|--print-keep-ask [host ...]]" >&2; exit 2 ;;
esac

reload() {
  sudo caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null
  sudo systemctl reload caddy
}

if [ "$UNDO" = 1 ] && [ ! -f "$BACKUP" ] && sudo test -f "$BLOCK"; then
  # Keep-ask installs leave no Caddyfile backup: undo is removing the block.
  sudo rm -f "$BLOCK"
  reload
  echo "removed $BLOCK (the Caddyfile was never changed)"
  exit 0
fi

if [ "$UNDO" = 1 ]; then
  [ -f "$BACKUP" ] || { echo "no backup at $BACKUP — nothing to undo" >&2; exit 1; }
  sudo cp "$BACKUP" "$CADDYFILE"
  sudo rm -f "$BLOCK"
  reload
  echo "restored $CADDYFILE and removed $BLOCK"
  exit 0
fi

if [ "$KEEP" = 1 ]; then
  # Never reaches the ask swap below: this branch always exits.
  block=$(keep_ask_block "$@") || exit 2
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$ENGINE/" || true)
  [ "$code" = 200 ] || { echo "the engine does not answer on $ENGINE (http $code) — deploy it first" >&2; exit 1; }
  before=$(sudo sha256sum "$CADDYFILE" | cut -d' ' -f1)
  prev=""
  if sudo test -f "$BLOCK"; then prev=$(sudo cat "$BLOCK"); fi
  printf '%s\n' "$block" | sudo tee "$BLOCK" >/dev/null
  sudo chmod 0644 "$BLOCK"
  if ! reload; then
    echo "caddy validate failed — putting the previous block back" >&2
    if [ -n "$prev" ]; then printf '%s\n' "$prev" | sudo tee "$BLOCK" >/dev/null; else sudo rm -f "$BLOCK"; fi
    exit 1
  fi
  after=$(sudo sha256sum "$CADDYFILE" | cut -d' ' -f1)
  [ "$before" = "$after" ] || { echo "the Caddyfile changed during a keep-ask install — investigate" >&2; exit 1; }
  echo "installed $BLOCK (keep-ask: $PREVIEW_HOST${1:+ + $# host(s)}); the global ask is untouched"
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
