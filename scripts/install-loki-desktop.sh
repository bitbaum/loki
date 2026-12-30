#!/usr/bin/env bash
# install-loki-desktop.sh — install Loki Desktop on Linux as a self-updating
# systemd user service.
#
#   ./scripts/install-loki-desktop.sh            # install/upgrade + wire the units
#   ./scripts/install-loki-desktop.sh --update   # check + apply (what the timer runs)
#   ./scripts/install-loki-desktop.sh --status   # what is installed vs. published
#
# ── Why this file exists ──────────────────────────────────────────────────────
#
# Loki Desktop ships an in-app updater (electron-updater, see
# desktop/src/main/index.ts). On a real box it silently could not finish the
# job, and the failure looked exactly like a working updater: the app checked,
# found 0.8.12, downloaded it, and posted "Loki Desktop v0.8.12 ready" — while
# staying on 0.8.11 for twelve days. Four independent reasons, each fatal:
#
#   1. The install was an EXTRACTED DIRECTORY (~/Applications/FleetRunner-0.8.11/).
#      electron-updater's detectInstallFormat() returns 'unknown' for that, and
#      on Linux it can only self-apply an AppImage. So it picked the .deb...
#   2. ...which needs `sudo dpkg -i`. Electron cannot escalate from userspace,
#      so the download parked in ~/.cache/fleet-runner-updater/pending/ forever.
#   3. The systemd unit hardcoded the VERSION IN THE PATH
#      (ExecStart=.../FleetRunner-0.8.11/fleet-runner). Even a perfect
#      self-update would have been overridden on the next boot — systemd would
#      have kept launching 0.8.11 out of the old directory.
#   4. The box cannot run an AppImage at all: AppImage type-2 needs libfuse2
#      (`libfuse.so.2`) and this machine has only libfuse3. So "just install the
#      AppImage and let electron-updater do its thing" is not available either —
#      the unit crash-loops with "AppImages require FUSE to run".
#
# Hence: download the AppImage, verify it, and EXTRACT it. Extraction needs no
# FUSE, so this works on every Linux box regardless of libfuse generation, and
# it produces exactly the layout the runner already ran from. The extracted
# tree goes in a versioned directory and a STABLE SYMLINK points at the current
# one, so the unit never names a version and an upgrade is one atomic rename.
#
# A systemd timer applies updates. It does not depend on the app being healthy,
# on a quit hook winning a race against SIGTERM, or on sudo — and every run
# lands in journald, so "did it update?" is a question with an answer.
#
# Deliberately no sudo anywhere: everything lives under $HOME and
# ~/.config/systemd/user. A background updater that needs a password is an
# updater that never runs.

set -euo pipefail

# A copy of this file that was cut short runs every setup line, never reaches
# the `case` at the bottom, and exits 0 having done nothing. That happened:
# the old laptop's ~/.local/bin/fleet-runner-update lost its last 6 lines, so
# its daily timer "succeeded" for weeks without updating (found 2026-12-18).
# The last line is a marker; when this runs from a file, refuse without it.
# (Piped through `curl | bash`, bash reads to the end before the case runs.)
if [ -f "${BASH_SOURCE[0]:-}" ] &&
  [ "$(tail -n 1 "${BASH_SOURCE[0]}")" != "# end of install-loki-desktop.sh" ]; then
  echo "[fleet-runner] ERROR: ${BASH_SOURCE[0]} is incomplete (a truncated copy?)." \
    "Reinstall: bash scripts/install-loki-desktop.sh --install" >&2
  exit 1
fi

# Loki serves its own releases (src/lib/desktop-releases.ts): GitHub hid the
# bitbaum organisation from anyone not signed in, so the old address,
# github.com/bitbaum/loki-releases, answered 404 to every timer (8 Dec 2026).
RELEASES_URL="${LOKI_DESKTOP_RELEASES_URL:-https://loki.orangecat.ch/download/desktop}"
APP_DIR="$HOME/Applications"
CURRENT_LINK="$APP_DIR/LokiDesktop"                # stable — never versioned
LEGACY_LINK="$APP_DIR/FleetRunner"
UNIT_DIR="$HOME/.config/systemd/user"
BIN_DIR="$HOME/.local/bin"
# The timer must keep working after the repo checkout it was installed from is
# gone (a worktree, a moved clone). write_units copies this script here and
# points the unit at the copy.
INSTALLED_SELF="$BIN_DIR/loki-desktop-update"
SERVICE="loki-desktop.service"
UPDATE_SERVICE="loki-desktop-update.service"
UPDATE_TIMER="loki-desktop-update.timer"
ASSET="Loki-Desktop-linux-x86_64.AppImage"
# Versions to keep on disk besides the running one — one is enough to roll back
# by hand (`ln -sfnT loki-desktop-<old> ~/Applications/LokiDesktop`).
KEEP_OLD=1

SELF="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"

# Partial downloads and half-extracted trees must never survive, whether we
# return, exit, or die.
WORK_DIR=""
cleanup() { [ -n "$WORK_DIR" ] && rm -rf "$WORK_DIR"; return 0; }
trap cleanup EXIT

log() { echo "[loki-desktop] $*"; }
die() { echo "[loki-desktop] ERROR: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "missing required tool: $1"; }

# ── Release lookup ────────────────────────────────────────────────────────────
# The releases repo is public, so this works with no token — which matters: the
# timer runs unattended and must not depend on a `gh auth` session.

# latest-linux.yml is the same manifest electron-updater reads, so the timer
# and the in-app updater can never disagree about what "latest" means.
manifest() {
  curl -fsSL "${RELEASES_URL}/latest-linux.yml"
}

latest_version() {
  manifest | sed -n 's/^version: *//p' | head -1
}

# Is $1 newer than $2? Only ever upgrade: the timer once would have put a
# machine on 0.8.77 back on the published 0.8.71, because it installed any
# version that was merely different (8 Dec 2026).
newer() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -1)" = "$1" ]
}

# The symlink IS the record of what is installed — not a version file that can
# drift from the tree it claims to describe.
installed_version() {
  local target
  target="$(readlink "$CURRENT_LINK" 2>/dev/null || readlink "$LEGACY_LINK" 2>/dev/null || true)"
  target="${target#loki-desktop-}"
  target="${target#fleet-runner-}"
  echo "$target" | grep . || echo "none"
}

# Read the sha512 belonging to our asset out of the files: list. Deliberately
# NOT the top-level `sha512:` — that one is keyed to `path:`, and a future
# manifest reordering could hand us the .deb's digest without anything looking
# wrong. index() rather than a regex: the asset name contains '.' and '-'.
asset_sha512() {
  awk -v a="$ASSET" '
    index($0, "url: " a) { found = 1; next }
    found && index($0, "sha512:") { sub(/^ *sha512: */, ""); print; exit }
  '
}

# ── Download → verify → extract → swap ────────────────────────────────────────

# Install the published build for tag $1 and point the stable symlink at it.
# Nothing touches the symlink until the download is checksum-verified AND the
# extracted tree is confirmed to contain a runnable binary.
fetch_and_install() {
  local yml version expected_sha actual image dest previous

  yml="$(manifest)" || die "cannot read ${RELEASES_URL}/latest-linux.yml"
  version="$(echo "$yml" | sed -n 's/^version: *//p' | head -1)"
  expected_sha="$(echo "$yml" | asset_sha512)"
  [ -n "$version" ] || die "manifest has no version"
  [ -n "$expected_sha" ] || die "manifest has no sha512 for $ASSET"

  mkdir -p "$APP_DIR"
  WORK_DIR="$(mktemp -d "$APP_DIR/.loki-desktop-work.XXXXXX")"
  image="$WORK_DIR/$ASSET"

  log "downloading $ASSET ($version)…"
  curl -fsSL -o "$image" "${RELEASES_URL}/${ASSET}" || die "download failed"

  actual="$(openssl dgst -sha512 -binary "$image" | openssl base64 -A)"
  [ "$actual" = "$expected_sha" ] || die "checksum mismatch — refusing to install
  expected: $expected_sha
  actual:   $actual"
  log "checksum verified"

  # --appimage-extract needs no FUSE (see reason 4 above) and always writes
  # ./squashfs-root relative to CWD, so it must run inside the work dir.
  chmod +x "$image"
  log "extracting…"
  ( cd "$WORK_DIR" && ./"$ASSET" --appimage-extract >/dev/null ) \
    || die "extraction failed"
  if [ -x "$WORK_DIR/squashfs-root/loki-desktop" ] && [ ! -e "$WORK_DIR/squashfs-root/fleet-runner" ]; then
    # Keep compatibility with existing desktop entries and units referencing fleet-runner.
    ln -sf loki-desktop "$WORK_DIR/squashfs-root/fleet-runner"
  fi
  [ -x "$WORK_DIR/squashfs-root/loki-desktop" ] || [ -x "$WORK_DIR/squashfs-root/fleet-runner" ] \
    || die "extracted tree has no runnable loki-desktop or fleet-runner binary — refusing to install"

  dest="$APP_DIR/loki-desktop-$version"
  rm -rf "$dest"
  mv "$WORK_DIR/squashfs-root" "$dest"

  previous="$(installed_version)"
  # A real directory here would make `mv -T` move the link INTO it rather than
  # replace it, quietly producing FleetRunner/FleetRunner. Fail loudly instead.
  if [ -d "$CURRENT_LINK" ] && [ ! -L "$CURRENT_LINK" ]; then
    die "$CURRENT_LINK is a real directory, not a symlink — move it aside first"
  fi
  # Atomic swap: create the new link beside the old one, then rename over it.
  # `ln -sfn` alone is not atomic — there is a window with no symlink at all,
  # and systemd starting in that window would fail to exec.
  ln -sfnT "loki-desktop-$version" "$CURRENT_LINK.new"
  mv -Tf "$CURRENT_LINK.new" "$CURRENT_LINK"
  log "installed $version → $CURRENT_LINK -> loki-desktop-$version"

  prune_old "$version" "$previous"
}

# Keep the running version plus $KEEP_OLD older trees (each ~500MB). Rollback
# stays possible without keeping every build ever downloaded.
prune_old() {
  local keep_current="$1" keep_previous="$2" d name
  for d in "$APP_DIR"/loki-desktop-*/ "$APP_DIR"/fleet-runner-*/; do
    [ -d "$d" ] || continue
    name="$(basename "$d")"
    if [ "$name" = "loki-desktop-$keep_current" ] || [ "$name" = "fleet-runner-$keep_current" ]; then continue; fi
    if [ "$KEEP_OLD" -gt 0 ] && { [ "$name" = "loki-desktop-$keep_previous" ] || [ "$name" = "fleet-runner-$keep_previous" ]; }; then continue; fi
    log "pruning old build $name"
    rm -rf "$d"
  done
}

# ── systemd units ─────────────────────────────────────────────────────────────

write_units() {
  mkdir -p "$UNIT_DIR" "$BIN_DIR"

  if [ "$SELF" != "$INSTALLED_SELF" ]; then
    install -m 0755 "$SELF" "$INSTALLED_SELF"
    # The timer runs this copy unattended, so a short copy must fail here,
    # where a person is watching, not silently every day after.
    cmp -s "$SELF" "$INSTALLED_SELF" || die "the updater copy at $INSTALLED_SELF differs from $SELF"
    log "updater copied to $INSTALLED_SELF"
  fi

  # The GPU flags are not cosmetic: this box's GPU process aborts (SIGABRT)
  # under Wayland, so software rendering is what keeps the runner alive.
  # No --no-sandbox: the app's own launcher (desktop/scripts/linux-launcher.sh)
  # keeps the Chromium sandbox on where the kernel allows it and falls back,
  # with a message in the journal, where it does not.
  cat > "$UNIT_DIR/$SERVICE" <<EOF
[Unit]
Description=Loki Desktop (Loki local executor) — supervised
After=graphical-session.target
PartOf=graphical-session.target
StartLimitIntervalSec=0

[Service]
Type=simple
# STABLE path — a symlink, never a versioned directory. The updater flips the
# symlink, so this line survives every upgrade untouched. Baking a version in
# here is what pinned this box to 0.8.11 while the app kept announcing 0.8.12.
# --background: at login it waits in the tray; opening it shows the window.
ExecStart=${CURRENT_LINK}/loki-desktop --background --disable-gpu --disable-gpu-compositing
Environment=WAYLAND_DISPLAY=wayland-0
Environment=DISPLAY=:0
Environment=ELECTRON_OZONE_PLATFORM_HINT=auto
# Quit in the tray means quit; only a crash brings it back. (Restart=always
# undid every Quit five seconds later.)
Restart=on-failure
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=graphical-session.target
EOF

  cat > "$UNIT_DIR/$UPDATE_SERVICE" <<EOF
[Unit]
Description=Loki Desktop — check for and apply updates
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=${INSTALLED_SELF} --update
StandardOutput=journal
StandardError=journal
EOF

  # Persistent=true is the point of the whole timer: a laptop asleep at the
  # scheduled hour runs the check on the next wake instead of skipping the day.
  # OnStartupSec covers the machine that was off for a week — it is current
  # before the first agent is dispatched, not a day later.
  cat > "$UNIT_DIR/$UPDATE_TIMER" <<EOF
[Unit]
Description=Loki Desktop — daily update check

[Timer]
OnCalendar=daily
OnStartupSec=10m
RandomizedDelaySec=30m
Persistent=true

[Install]
WantedBy=timers.target
EOF

  systemctl --user disable --now fleet-runner.service fleet-runner-update.timer fleet-runner-update.service >/dev/null 2>&1 || true
  rm -f "$UNIT_DIR/fleet-runner.service" "$UNIT_DIR/fleet-runner-update.service" "$UNIT_DIR/fleet-runner-update.timer" \
        "$BIN_DIR/fleet-runner-update"
  if [ -L "$LEGACY_LINK" ] || [ -e "$LEGACY_LINK" ]; then
    rm -f "$LEGACY_LINK"
  fi
  systemctl --user daemon-reload
  log "units written to $UNIT_DIR"
  write_launcher
}

# The menu entry and its icon. The installer never wrote one, so the only
# launcher a person had was a years-old .deb's "Fleet Runner" (8 Dec 2026).
# It points at the stable link, so an upgrade needs no new entry.
write_launcher() {
  local apps="$HOME/.local/share/applications" icons="$HOME/.local/share/icons/hicolor"
  mkdir -p "$apps"
  cat > "$apps/loki-desktop.desktop" <<EOF2
[Desktop Entry]
Type=Application
Name=Loki Desktop
Comment=Loki on this computer: your sessions, your terminal, your machines
Exec=${CURRENT_LINK}/loki-desktop %U
Icon=loki-desktop
Terminal=false
Categories=Development;
MimeType=x-scheme-handler/loki;
StartupWMClass=loki-desktop
EOF2
  # The icon ships inside the app (resources/icons/<size>.png).
  local size src
  for size in 16x16 24x24 32x32 48x48 64x64 128x128 256x256 512x512; do
    src="$CURRENT_LINK/resources/icons/$size.png"
    [ -f "$src" ] || continue
    mkdir -p "$icons/$size/apps"
    cp "$src" "$icons/$size/apps/loki-desktop.png"
  done
  # An old system-wide "Fleet Runner" entry (from a .deb) is hidden for this
  # person; removing the package itself needs sudo, which this never asks for.
  if [ -f /usr/share/applications/fleet-runner.desktop ]; then
    printf '[Desktop Entry]\nType=Application\nName=Loki Desktop\nHidden=true\nNoDisplay=true\n' \
      > "$apps/fleet-runner.desktop"
  fi
  command -v xdg-mime >/dev/null && xdg-mime default loki-desktop.desktop x-scheme-handler/loki || true
  command -v update-desktop-database >/dev/null && update-desktop-database "$apps" >/dev/null 2>&1 || true
  command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -f -t "$icons" >/dev/null 2>&1 || true
  log "launcher written: $apps/loki-desktop.desktop"
}

# ── Modes ─────────────────────────────────────────────────────────────────────

# `systemctl is-active` prints its answer AND exits non-zero when the unit is
# not running, so `$(... || echo inactive)` yields TWO lines. Take the printed
# answer and only fall back when it is empty (unit file absent entirely).
unit_state() {
  local state
  state="$(systemctl --user is-active "$1" 2>/dev/null || true)"
  echo "${state:-unknown}"
}

do_status() {
  local published
  published="$(latest_version)" || true
  echo "installed:  $(installed_version)"
  echo "published:  ${published:-<unreachable>}  (${RELEASES_URL})"
  echo "binary:     $CURRENT_LINK/loki-desktop -> $(readlink "$CURRENT_LINK" 2>/dev/null || echo '<no symlink>')"
  echo "service:    $(unit_state "$SERVICE")"
  echo "timer:      $(unit_state "$UPDATE_TIMER")"
}

do_update() {
  local published current
  published="$(latest_version)"
  [ -n "$published" ] || die "could not read the latest release from $RELEASES_URL"
  current="$(installed_version)"

  if { [ -x "$CURRENT_LINK/loki-desktop" ] || [ -x "$CURRENT_LINK/fleet-runner" ]; } && ! newer "$published" "$current"; then
    log "up to date ($current; published $published) — nothing to do"
    return 0
  fi

  log "update: $current → $published"
  fetch_and_install
  # Restart only after a verified swap. A failed download or extraction exits
  # non-zero above and leaves the running version untouched.
  if systemctl --user is-active --quiet "$SERVICE"; then
    systemctl --user restart "$SERVICE"
    log "restarted $SERVICE on $published"
  else
    log "$SERVICE not running — new version will be used on next start"
  fi
}

do_install() {
  [ -n "$(latest_version)" ] || die "could not read the latest release from $RELEASES_URL"
  fetch_and_install
  write_units
  systemctl --user enable --now "$UPDATE_TIMER" >/dev/null 2>&1 || \
    die "could not enable $UPDATE_TIMER"
  systemctl --user enable "$SERVICE" >/dev/null 2>&1 || true
  systemctl --user restart "$SERVICE"
  log "Loki Desktop $(installed_version) running; daily update check armed"
  do_status
}

need curl
need openssl
need systemctl

case "${1:-}" in
  --update) do_update ;;
  --status) do_status ;;
  ""|--install) do_install ;;
  *) die "unknown option: $1 (use --install, --update or --status)" ;;
esac
# end of install-loki-desktop.sh
