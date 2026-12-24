#!/usr/bin/env bash
#
# Give a prospect preview its own address: <label>.orangecat.ch.
#
#   attach-preview-host.sh <label> [--dry-run]
#   attach-preview-host.sh <label> --domain <host> [--dry-run]   its owner's domain
#   attach-preview-host.sh <label> --free [--dry-run]            back to the free one
#   attach-preview-host.sh <label> --detach [--dry-run]
#
# A preview is a folder served by Loki at /p/<label>/ behind the access code
# (docs/architecture/prospect-previews.md). This makes the same preview the
# whole of <label>.orangecat.ch, so what a prospect is sent reads like their
# own site.
#
# --domain makes a domain they bought the address: it is served (and its www.
# when that points here too), and the free address answers with a 308 to it. The
# first line of the file remembers it, so a plain run (ensure-preview.sh heal,
# every six hours) writes the same thing again instead of undoing it.
#
# Exit codes: 3 the domain does not point at this server, nothing was changed;
# 4 the address changed but does not answer over HTTPS yet; 1 anything else.
#
# Wildcard DNS (*.orangecat.ch) already points every label at the box, so there
# is no record to set. The vhost (lib.sh, preview_vhost) is the public switch,
# and Caddy fetches the certificate the first time the host is asked for.
#
# Refuses a label that is reserved, malformed, or already some other site's
# host. Idempotent. Prints LIVE_URL=<url> as its last line for the app.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
source "$HERE/lib.sh"

LABEL=""; DETACH=0; DRY=0; FREE=0; DOMAIN=""
while [ $# -gt 0 ]; do
  case "$1" in
    --detach)  DETACH=1; shift ;;
    --free)    FREE=1; shift ;;
    --domain)  DOMAIN="${2:-}"; [ -n "$DOMAIN" ] || { echo "--domain needs a domain" >&2; exit 2; }; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    -h|--help) sed -n '2,32p' "$0"; exit 0 ;;
    -*) echo "unknown flag: $1" >&2; exit 2 ;;
    *) [ -z "$LABEL" ] || { echo "unexpected arg: $1" >&2; exit 2; }; LABEL="$1"; shift ;;
  esac
done
[ -n "$LABEL" ] || { echo "usage: attach-preview-host.sh <label> [--detach]" >&2; exit 2; }
[[ "$LABEL" =~ ^[a-z0-9]([a-z0-9-]{0,46}[a-z0-9])?$ ]] || { echo "refused: '$LABEL' is not a valid address label" >&2; exit 1; }

BASE="$SITES_BASE_DOMAIN"
HOST="$LABEL.$BASE"
PORT="${LOKI_APP_PORT:-4002}"
FILE="/etc/caddy/apps.d/preview-$LABEL.caddy"

if [ "$DETACH" = 1 ]; then
  if [ "$DRY" = 1 ]; then echo "would remove $FILE"; exit 0; fi
  box "sudo rm -f $FILE && sudo caddy validate --config /etc/caddy/Caddyfile >/dev/null && sudo systemctl reload caddy"
  echo "detached $HOST"
  exit 0
fi

# Reserved labels and anything the register already serves: a preview must not
# shadow, or be shadowed by, a real site. The register's own rows are the SSOT.
case "$LABEL" in
  www|api|app|admin|loki|bridge|mail|smtp|imap|ns1|ns2|mx|login|auth|account|billing|pay|wallet|support|security|p)
    echo "refused: '$LABEL' is reserved" >&2; exit 1 ;;
esac
if grep -v '^#' "$MANIFEST" | cut -d'|' -f3 | tr ',' '\n' | grep -qx "$HOST"; then
  echo "refused: $HOST is already a registered site" >&2; exit 1
fi

# The hosts of its own it is on now, from the file's first line.
if [ "$DRY" = 1 ]; then OWN="${FAKE_OWN:-}"
else OWN=$(box "sudo sed -n 's/^# own-domain //p' $FILE 2>/dev/null || true"); fi
[ "$FREE" = 0 ] || OWN=""

if [ -n "$DOMAIN" ]; then
  DOMAIN=$(printf '%s' "$DOMAIN" | tr 'A-Z' 'a-z'); DOMAIN="${DOMAIN%.}"
  [[ "$DOMAIN" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{1,59})$ ]] \
    || { echo "refused: '$DOMAIN' is not a domain name" >&2; exit 1; }
  is_base_host "$DOMAIN" "$BASE" && { echo "refused: $DOMAIN is under $BASE, the free address" >&2; exit 1; }
  for h in "$DOMAIN" "www.${DOMAIN#www.}"; do
    if cat "$MANIFEST" "$HERE/apps.conf" | grep -v '^#' | cut -d'|' -f3 | tr ',' '\n' | grep -qxF "$h"; then
      echo "refused: $h is already a registered site" >&2; exit 1
    fi
    # Another folder's domain, or a block written by hand.
    if [ "$DRY" != 1 ]; then
      other=$(box "sudo grep -lwF -- '$h' /etc/caddy/Caddyfile /etc/caddy/apps.d/*.caddy 2>/dev/null | grep -vxF '$FILE' || true")
      [ -z "$other" ] || { echo "refused: $h is already served by ${other%%$'\n'*}" >&2; exit 1; }
    fi
  done
  rc=0; points_here "$DOMAIN" || rc=$?
  [ "$rc" = 0 ] || { echo "$DOMAIN does not point at this server yet. Nothing was changed." >&2; exit 3; }
  OWN="$DOMAIN"
  if [[ "$DOMAIN" != www.* ]] && points_here "www.$DOMAIN"; then OWN="$OWN www.$DOMAIN"; fi
fi

if [ -n "$OWN" ]; then
  CANONICAL="${OWN%% *}"
  VHOST="# own-domain $OWN
$(preview_vhost "$LABEL" "${OWN// /, }" "$PORT")

# The free address keeps working and forwards, method and body intact.
$HOST {
  import access_log
  redir https://$CANONICAL{uri} 308
}"
else
  CANONICAL="$HOST"
  VHOST="$(preview_vhost "$LABEL" "$HOST" "$PORT")"
fi
if [ "$DRY" = 1 ]; then printf '%s\n' "$VHOST"; echo "LIVE_URL=https://$CANONICAL/"; exit 0; fi

# The file as it was comes back if Caddy does not accept the new one: a file
# that does not validate would hold up every later change on this server.
box "sudo mkdir -p /etc/caddy/apps.d && { sudo cp -p $FILE $FILE.before 2>/dev/null || sudo rm -f $FILE.before; } && sudo tee $FILE >/dev/null <<'CADDY_EOF'
$VHOST
CADDY_EOF"
if ! box "sudo caddy validate --config /etc/caddy/Caddyfile >/dev/null && sudo systemctl reload caddy && echo 'caddy reloaded OK'"; then
  box "if sudo test -f $FILE.before; then sudo mv $FILE.before $FILE; else sudo rm -f $FILE; fi"
  echo "Caddy refused the new address. The old one is back." >&2
  exit 1
fi
box "sudo rm -f $FILE.before"
if [ -n "$DOMAIN" ] && ! wait_for_site "$CANONICAL"; then
  echo "LIVE_URL=https://$CANONICAL/"
  exit 4
fi
echo "LIVE_URL=https://$CANONICAL/"
