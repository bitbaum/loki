#!/bin/sh
# Install Loki Desktop on this Linux computer.
#   curl -fsSL https://loki.orangecat.ch/install.sh -o loki-install.sh && sh loki-install.sh
#
# Not "curl | sh": without curl, sh gets nothing to run and that line ends as
# if it had worked. It turns on start at login and removes earlier installs.
#
# POSIX sh. Reads /etc/os-release. Idempotent. sudo only when the package
# manager needs it, and says so first. Never prints secrets.

set -eu

ORIGIN="${LOKI_INSTALL_ORIGIN:-https://loki.orangecat.ch}"
DOWNLOAD="$ORIGIN/download/desktop"
APP_NAME="Loki Desktop"
BIN_NAME="loki-desktop"
DESKTOP_ID="loki-desktop.desktop"
OS_RELEASE="${LOKI_OS_RELEASE:-/etc/os-release}"
FLAKE="github:bitbaum/loki#desktop"
NIX_FLAGS="--extra-experimental-features 'nix-command flakes'"

say() { printf '%s\n' "$*"; }
die() { say "$*" >&2; exit 1; }

has() { command -v "$1" >/dev/null 2>&1; }

need() {
  has "$1" || die "This install needs $1, and it is not on this computer. Install $1, then run this again. Nothing was installed."
}

fetch() {
  curl --proto '=https' --tlsv1.2 -fsSL "$@"
}

# The checksum of a file, in hex. The first tool that is there does it.
sha512_of() {
  if has sha512sum; then
    sha512sum "$1" | cut -d ' ' -f 1
  elif has shasum; then
    shasum -a 512 "$1" | cut -d ' ' -f 1
  elif has python3; then
    python3 -c 'import hashlib,sys; print(hashlib.sha512(open(sys.argv[1],"rb").read()).hexdigest())' "$1"
  else
    die "This install needs sha512sum, shasum or python3 to check the download, and none of them is on this computer. Nothing was installed."
  fi
}

# base64 on stdin, hex on stdout. base64 and od come with sha512sum.
hex_of_base64() {
  if has base64 && has od; then
    base64 -d | od -An -v -tx1 | tr -d ' \n'
  elif has base64 && has xxd; then
    base64 -d | xxd -p | tr -d '\n'
  elif has python3; then
    python3 -c 'import sys,base64; print(base64.b64decode(sys.stdin.read()).hex())'
  else
    die "This install needs base64 with od or xxd, or python3, to read the published checksum, and they are not on this computer. Nothing was installed."
  fi
}

# latest-linux.yml lists each file's sha512 in base64. Both sides are compared in hex.
published_sha512() {
  name="$1"
  fetch "$DOWNLOAD/latest-linux.yml" | awk -v name="$name" '
    $1 == "-" && $2 == "url:" { hit = ($3 == name) }
    hit && $1 == "sha512:" { print $2; exit }
  '
}

verify_download() {
  file="$1"
  name="$2"
  want=$(published_sha512 "$name" | tr -d "\"'")
  [ -n "$want" ] || die "The published checksum for $name is missing. Nothing was installed."
  want=$(printf '%s' "$want" | hex_of_base64)
  got=$(sha512_of "$file")
  [ "$got" = "$want" ] || die "The download of $name did not match its published checksum. Nothing was installed."
}

# Same mapping as src/lib/linux-install.ts
choice_from_os_release() {
  id=""
  like=""
  if [ -f "$OS_RELEASE" ]; then
    # shellcheck disable=SC1090
    . "$OS_RELEASE"
    id=$(printf '%s' "${ID:-}" | tr '[:upper:]' '[:lower:]')
    like=$(printf '%s' "${ID_LIKE:-}" | tr '[:upper:]' '[:lower:]')
  fi
  tokens="$id $like"
  case " $tokens " in
    *" nixos "*) echo nix; return ;;
  esac
  case " $tokens " in
    *" debian "*|*" ubuntu "*|*" linuxmint "*|*" pop "*|*" elementary "*|*" zorin "*|*" raspbian "*)
      echo deb; return ;;
  esac
  case " $tokens " in
    *" fedora "*|*" rhel "*|*" centos "*|*" rocky "*|*" almalinux "*|*" opensuse "*|*" opensuse-tumbleweed "*|*" opensuse-leap "*|*" sles "*|*" suse "*)
      echo rpm; return ;;
  esac
  echo appimage
}

published_version() {
  fetch "$DOWNLOAD/latest-linux.yml" 2>/dev/null | sed -n 's/^version:[[:space:]]*//p' | head -n 1 | tr -d "\"'"
}

install_icons() {
  prefix="$1"
  icon_root="$prefix/share/icons/hicolor"
  src_icon=""
  sized_dir=""
  for candidate in \
    /opt/Loki\ Desktop/resources/icon.png \
    /opt/loki-desktop/resources/icon.png \
    "$HOME/.local/share/loki-desktop/icon.png" \
    "$HOME/.local/share/loki-desktop/squashfs-root/resources/icon.png"
  do
    if [ -f "$candidate" ]; then src_icon="$candidate"; break; fi
  done
  for candidate in \
    /opt/Loki\ Desktop/resources/icons \
    /opt/loki-desktop/resources/icons \
    "$HOME/.local/share/loki-desktop/icons" \
    "$HOME/.local/share/loki-desktop/squashfs-root/resources/icons"
  do
    if [ -d "$candidate" ]; then sized_dir="$candidate"; break; fi
  done
  [ -n "$src_icon" ] || [ -n "$sized_dir" ] || return 0
  for size in 16 22 24 32 48 64 128 256 512; do
    dir="$icon_root/${size}x${size}/apps"
    mkdir -p "$dir"
    if [ -n "$sized_dir" ] && [ -f "$sized_dir/${size}x${size}.png" ]; then
      cp "$sized_dir/${size}x${size}.png" "$dir/$BIN_NAME.png"
    elif [ -n "$src_icon" ] && command -v convert >/dev/null 2>&1; then
      convert "$src_icon" -resize "${size}x${size}" "$dir/$BIN_NAME.png" 2>/dev/null || cp "$src_icon" "$dir/$BIN_NAME.png"
    elif [ -n "$src_icon" ]; then
      cp "$src_icon" "$dir/$BIN_NAME.png"
    fi
  done
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f "$icon_root" >/dev/null 2>&1 || true
  fi
}

write_desktop() {
  dest="$1"
  exec_line="$2"
  mkdir -p "$(dirname "$dest")"
  cat > "$dest" <<EOF
[Desktop Entry]
Type=Application
Name=$APP_NAME
Comment=Loki Desktop
Exec=$exec_line %U
Icon=$BIN_NAME
Terminal=false
Categories=Development;
StartupWMClass=loki-desktop
MimeType=x-scheme-handler/loki;
EOF
}

write_autostart() {
  exec_line="$1"
  dir="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
  mkdir -p "$dir"
  cat > "$dir/$DESKTOP_ID" <<EOF
[Desktop Entry]
Type=Application
Name=$APP_NAME
Exec=$exec_line --background
X-GNOME-Autostart-enabled=true
EOF
}

remove_old() {
  # Earlier names, the old ~/Applications/FleetRunner layout, its user units,
  # leftover AppImages, and extracted trees. Called after the new install
  # succeeds, so a failed download or package install leaves the previous one.
  # Do not delete ~/.local/share/applications/fleet-runner.desktop when it is
  # the Hidden=true stub that keeps an old system launcher of the earlier name hidden.
  apps="$HOME/.local/share/applications"
  if [ -f "$apps/fleet-runner.desktop" ] && ! grep -q '^Hidden=true' "$apps/fleet-runner.desktop"; then
    rm -f "$apps/fleet-runner.desktop"
  fi
  if [ -f /usr/share/applications/fleet-runner.desktop ]; then
    mkdir -p "$apps"
    printf '[Desktop Entry]\nType=Application\nName=Loki Desktop\nHidden=true\nNoDisplay=true\n' \
      > "$apps/fleet-runner.desktop"
  fi
  rm -f "$apps/Fleet-Runner.desktop" \
        "$apps/loki-desktop.desktop" \
        "${XDG_CONFIG_HOME:-$HOME/.config}/autostart/fleet-runner.desktop" 2>/dev/null || true
  if command -v systemctl >/dev/null 2>&1; then
    systemctl --user disable --now fleet-runner.service fleet-runner-update.timer fleet-runner-update.service >/dev/null 2>&1 || true
  fi
  rm -f "${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/fleet-runner.service" \
        "${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/fleet-runner-update.service" \
        "${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/fleet-runner-update.timer" \
        "$HOME/.local/bin/fleet-runner-update" 2>/dev/null || true
  if command -v systemctl >/dev/null 2>&1; then
    systemctl --user daemon-reload >/dev/null 2>&1 || true
  fi
  if [ -d "$HOME/Applications" ]; then
    rm -rf "$HOME/Applications/FleetRunner" \
           "$HOME/Applications"/fleet-runner-* \
           "$HOME/Applications"/FleetRunner-* "$HOME/Applications"/Fleet-Runner-* \
           "$HOME/Applications"/Loki-Desktop-* "$HOME/Applications"/loki-desktop-* 2>/dev/null || true
  fi
  rm -f "$HOME/.local/share/loki-desktop/"*.AppImage \
        "$HOME/.local/bin/fleet-runner" \
        "$HOME/.local/bin/Fleet-Runner" 2>/dev/null || true
  rm -rf "$HOME/.local/share/loki-desktop/squashfs-root" 2>/dev/null || true
}

as_root() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo "$@"
  else
    die "This install needs root for the package manager, and sudo is not available."
  fi
}

ARCH=$(uname -m)
[ "$ARCH" = "x86_64" ] || die "Loki Desktop is published for x86_64 only. This computer is $ARCH."

PKG=$(choice_from_os_release)
# Said before anything else. The Nix route downloads with nix itself.
[ "$PKG" = nix ] || need curl
VERSION=$(published_version || true)
[ -n "$VERSION" ] || VERSION="unknown"

say "Loki Desktop install"
say "This computer: $PKG package"
say "Published version: $VERSION"

case "$PKG" in
  nix)
    if [ -f "$OS_RELEASE" ] && grep -qiE '^(ID|ID_LIKE)=.*tlonix' "$OS_RELEASE"; then
      say "This is Tlonix. Loki's agent is already on this computer (tlonix.loki)."
      say "Do not install a second agent with nix profile."
      say "Keep tlonix.loki. The NixOS module programs.loki-desktop does not start"
      say "Loki Desktop when loki-agent is already there."
      exit 0
    fi
    if command -v tlonix-loki >/dev/null 2>&1 || systemctl --user is-active --quiet loki-agent.service 2>/dev/null; then
      say "Loki's agent is already running for this user. A second agent is not started."
      say "Keep that agent. Do not also start Loki Desktop on this computer."
      exit 0
    fi
    say "This is NixOS. Use the Nix route; it does not need sudo:"
    say "  nix profile install $NIX_FLAGS $FLAKE"
    say "  nix run $NIX_FLAGS $FLAKE"
    if command -v nix >/dev/null 2>&1; then
      say "nix is on this computer. Installing the full Loki Desktop agent now."
      nix profile install --extra-experimental-features 'nix-command flakes' "$FLAKE"
      remove_old
      mkdir -p "$HOME/.local/share/applications" "${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
      profile_bin="$HOME/.nix-profile/bin/$BIN_NAME"
      [ -x "$profile_bin" ] || profile_bin=$(command -v "$BIN_NAME" || true)
      [ -n "$profile_bin" ] || die "nix profile install finished, but loki-desktop is not on the profile."
      write_desktop "$HOME/.local/share/applications/$DESKTOP_ID" "$profile_bin"
      write_autostart "$profile_bin"
      say "Installed Loki Desktop with nix profile. Icon and start-on-login are registered."
      say "The earlier background service, its update timer, and the earlier Applications folder were removed if they were there."
    else
      die "nix is not on PATH. Install Nix, then run the line above."
    fi
    ;;
  deb)
    tmp=$(mktemp -d)
    if [ "$(id -u)" -eq 0 ]; then
      say "Debian, Ubuntu or Mint: installing the .deb as root."
    else
      say "Debian, Ubuntu or Mint: the .deb needs the package manager, so this will ask for sudo."
    fi
    fetch -o "$tmp/loki.deb" "$DOWNLOAD/Loki-Desktop-linux-amd64.deb"
    verify_download "$tmp/loki.deb" "Loki-Desktop-linux-amd64.deb"
    as_root apt-get install -y "$tmp/loki.deb"
    remove_old
    rm -rf "$tmp"
    write_autostart "/usr/bin/$BIN_NAME"
    say "Installed Loki Desktop $VERSION from the .deb. Start-on-login is registered."
    ;;
  rpm)
    tmp=$(mktemp -d)
    if fetch -o "$tmp/loki.rpm" "$DOWNLOAD/Loki-Desktop-linux-x86_64.rpm" 2>/dev/null; then
      verify_download "$tmp/loki.rpm" "Loki-Desktop-linux-x86_64.rpm"
      remove_old
      if [ "$(id -u)" -eq 0 ]; then
        say "Fedora or openSUSE: installing the .rpm as root."
      else
        say "Fedora or openSUSE: the .rpm needs the package manager, so this will ask for sudo."
      fi
      if command -v dnf >/dev/null 2>&1; then
        as_root dnf install -y "$tmp/loki.rpm"
      elif command -v zypper >/dev/null 2>&1; then
        as_root zypper --non-interactive install "$tmp/loki.rpm"
      else
        as_root rpm -U "$tmp/loki.rpm"
      fi
      rm -rf "$tmp"
      write_autostart "/usr/bin/$BIN_NAME"
      say "Installed Loki Desktop $VERSION from the .rpm. Icon and start-on-login are registered."
    else
      say "No .rpm is published yet. Installing the AppImage instead; sudo is not needed."
      PKG=appimage
    fi
    ;;
esac

if [ "$PKG" = appimage ]; then
  dest_dir="$HOME/.local/share/loki-desktop"
  mkdir -p "$dest_dir" "$HOME/.local/bin" "$HOME/.local/share/applications"
  say "Installing the AppImage for this computer. sudo is not needed."
  tmp=$(mktemp -d)
  fetch -o "$tmp/$BIN_NAME.AppImage" "$DOWNLOAD/Loki-Desktop-linux-x86_64.AppImage"
  verify_download "$tmp/$BIN_NAME.AppImage" "Loki-Desktop-linux-x86_64.AppImage"
  remove_old
  mkdir -p "$dest_dir"
  mv "$tmp/$BIN_NAME.AppImage" "$dest_dir/$BIN_NAME.AppImage"
  rm -rf "$tmp"
  chmod +x "$dest_dir/$BIN_NAME.AppImage"
  # Keep a copy of the icon next to the AppImage for the menu entry.
  if [ -x "$dest_dir/$BIN_NAME.AppImage" ]; then
    (cd "$dest_dir" && "./$BIN_NAME.AppImage" --appimage-extract resources/icon.png >/dev/null 2>&1) || true
    (cd "$dest_dir" && "./$BIN_NAME.AppImage" --appimage-extract resources/icons >/dev/null 2>&1) || true
    if [ -f "$dest_dir/squashfs-root/resources/icon.png" ]; then
      cp "$dest_dir/squashfs-root/resources/icon.png" "$dest_dir/icon.png"
    fi
    if [ -d "$dest_dir/squashfs-root/resources/icons" ]; then
      rm -rf "$dest_dir/icons"
      cp -r "$dest_dir/squashfs-root/resources/icons" "$dest_dir/icons"
    fi
    rm -rf "$dest_dir/squashfs-root"
  fi
  ln -sfn "$dest_dir/$BIN_NAME.AppImage" "$HOME/.local/bin/$BIN_NAME"
  install_icons "$HOME/.local"
  write_desktop "$HOME/.local/share/applications/$DESKTOP_ID" "$dest_dir/$BIN_NAME.AppImage"
  write_autostart "$dest_dir/$BIN_NAME.AppImage"
  say "Installed Loki Desktop $VERSION as an AppImage. Icon and start-on-login are registered."
fi

say "It starts when you log in. Earlier installs of Loki on this computer were removed."
say "Open Loki Desktop from the applications menu, or run: $BIN_NAME"
say "Then sign in."
