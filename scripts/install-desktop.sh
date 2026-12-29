#!/bin/sh
# Install Loki Desktop on this Linux computer.
#   curl -fsSL https://loki.orangecat.ch/install.sh | sh
#
# POSIX sh. Reads /etc/os-release. Idempotent. sudo only when the package
# manager needs it, and says so first. Never prints secrets.

set -eu

ORIGIN="${LOKI_INSTALL_ORIGIN:-https://loki.orangecat.ch}"
DOWNLOAD="$ORIGIN/download/desktop"
APP_NAME="Loki Desktop"
BIN_NAME="loki-desktop"
DESKTOP_ID="loki-desktop.desktop"

say() { printf '%s\n' "$*"; }
die() { say "$*" >&2; exit 1; }

need() {
  command -v "$1" >/dev/null 2>&1 || die "This install needs $1 on the computer."
}

# Same mapping as src/lib/linux-install.ts
choice_from_os_release() {
  id=""
  like=""
  if [ -f /etc/os-release ]; then
    # shellcheck disable=SC1091
    . /etc/os-release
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
  need curl
  curl -fsSL "$DOWNLOAD/latest-linux.yml" 2>/dev/null | sed -n 's/^version:[[:space:]]*//p' | head -n 1 | tr -d "\"'"
}

install_icons() {
  prefix="$1"
  icon_root="$prefix/share/icons/hicolor"
  src_icon=""
  for candidate in \
    /opt/Loki\ Desktop/resources/icon.png \
    /opt/loki-desktop/resources/icon.png \
    "$HOME/.local/share/loki-desktop/icon.png" \
    "$HOME/.local/share/loki-desktop/squashfs-root/resources/icon.png"
  do
    if [ -f "$candidate" ]; then src_icon="$candidate"; break; fi
  done
  [ -n "$src_icon" ] || return 0
  for size in 16 22 24 32 48 64 128 256 512; do
    dir="$icon_root/${size}x${size}/apps"
    mkdir -p "$dir"
    if command -v convert >/dev/null 2>&1; then
      convert "$src_icon" -resize "${size}x${size}" "$dir/$BIN_NAME.png" 2>/dev/null || cp "$src_icon" "$dir/$BIN_NAME.png"
    else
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
Comment=See and control this computer from Loki
Exec=$exec_line
Icon=$BIN_NAME
Terminal=false
Categories=Development;
StartupWMClass=loki-desktop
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
  # Earlier names and leftover extracted trees.
  rm -f "$HOME/.local/share/applications/fleet-runner.desktop" \
        "$HOME/.local/share/applications/Fleet-Runner.desktop" \
        "${XDG_CONFIG_HOME:-$HOME/.config}/autostart/fleet-runner.desktop" 2>/dev/null || true
  if [ -d "$HOME/Applications" ]; then
    rm -rf "$HOME/Applications"/FleetRunner-* "$HOME/Applications"/Fleet-Runner-* 2>/dev/null || true
  fi
}

PKG=$(choice_from_os_release)
VERSION=$(published_version || true)
[ -n "$VERSION" ] || VERSION="unknown"

say "Loki Desktop install"
say "This computer: $(choice_from_os_release) package"
say "Published version: $VERSION"

remove_old

case "$PKG" in
  nix)
    say "This is NixOS. Use the Nix route; it does not need sudo:"
    say "  nix profile install github:bitbaum/loki#desktop"
    say "  nix run github:bitbaum/loki#desktop"
    say "Tlonix: import the Loki Desktop module from that flake."
    if command -v nix >/dev/null 2>&1; then
      say "nix is on this computer. Installing the full Loki Desktop agent now."
      nix profile install github:bitbaum/loki#desktop
      mkdir -p "$HOME/.local/share/applications" "${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
      if [ -f "$HOME/.nix-profile/share/applications/loki-desktop.desktop" ]; then
        cp "$HOME/.nix-profile/share/applications/loki-desktop.desktop" \
          "$HOME/.local/share/applications/loki-desktop.desktop"
      fi
      write_autostart "$HOME/.nix-profile/bin/$BIN_NAME"
      say "Installed Loki Desktop with nix profile. Icon and start-on-login are registered."
    else
      die "nix is not on PATH. Install Nix, then run the line above."
    fi
    ;;
  deb)
    need curl
    tmp=$(mktemp -d)
    say "Debian, Ubuntu or Mint: the .deb needs the package manager, so this will ask for sudo."
    curl -fsSL -o "$tmp/loki.deb" "$DOWNLOAD/Loki-Desktop-linux-amd64.deb"
    if command -v sudo >/dev/null 2>&1; then
      sudo dpkg -i "$tmp/loki.deb" || sudo apt-get install -f -y
    else
      die "sudo is not available. Run: su -c 'dpkg -i $tmp/loki.deb'"
    fi
    rm -rf "$tmp"
    install_icons /usr
    write_autostart "/usr/bin/$BIN_NAME"
    say "Installed Loki Desktop $VERSION from the .deb. Icon and start-on-login are registered."
    ;;
  rpm)
    need curl
    tmp=$(mktemp -d)
    if curl -fsSL -o "$tmp/loki.rpm" "$DOWNLOAD/Loki-Desktop-linux-x86_64.rpm" 2>/dev/null; then
      say "Fedora or openSUSE: the .rpm needs the package manager, so this will ask for sudo."
      if command -v sudo >/dev/null 2>&1; then
        if command -v dnf >/dev/null 2>&1; then
          sudo dnf install -y "$tmp/loki.rpm"
        elif command -v zypper >/dev/null 2>&1; then
          sudo zypper --non-interactive install "$tmp/loki.rpm"
        else
          sudo rpm -U "$tmp/loki.rpm"
        fi
      else
        die "sudo is not available."
      fi
      rm -rf "$tmp"
      install_icons /usr
      write_autostart "/usr/bin/$BIN_NAME"
      say "Installed Loki Desktop $VERSION from the .rpm. Icon and start-on-login are registered."
    else
      say "No .rpm is published yet. Installing the AppImage instead; sudo is not needed."
      PKG=appimage
    fi
    ;;
esac

if [ "$PKG" = appimage ]; then
  need curl
  dest_dir="$HOME/.local/share/loki-desktop"
  mkdir -p "$dest_dir" "$HOME/.local/bin" "$HOME/.local/share/applications"
  say "Installing the AppImage for this computer. sudo is not needed."
  curl -fsSL -o "$dest_dir/$BIN_NAME.AppImage" "$DOWNLOAD/Loki-Desktop-linux-x86_64.AppImage"
  chmod +x "$dest_dir/$BIN_NAME.AppImage"
  # Keep a copy of the icon next to the AppImage for the menu entry.
  if [ -x "$dest_dir/$BIN_NAME.AppImage" ]; then
    (cd "$dest_dir" && "./$BIN_NAME.AppImage" --appimage-extract resources/icon.png >/dev/null 2>&1) || true
    if [ -f "$dest_dir/squashfs-root/resources/icon.png" ]; then
      cp "$dest_dir/squashfs-root/resources/icon.png" "$dest_dir/icon.png"
      rm -rf "$dest_dir/squashfs-root"
    fi
  fi
  ln -sfn "$dest_dir/$BIN_NAME.AppImage" "$HOME/.local/bin/$BIN_NAME"
  install_icons "$HOME/.local"
  write_desktop "$HOME/.local/share/applications/$DESKTOP_ID" "$dest_dir/$BIN_NAME.AppImage"
  write_autostart "$dest_dir/$BIN_NAME.AppImage"
  say "Installed Loki Desktop $VERSION as an AppImage. Icon and start-on-login are registered."
fi

say "Open Loki Desktop from the applications menu, or run: $BIN_NAME"
say "Then sign in. To watch this computer from another device, open Compute in Loki."
