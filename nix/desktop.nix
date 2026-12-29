# Full Loki Desktop: electron-vite build of desktop/, wrapped with Electron 43.
# Not a thin window — tray, screen share, control, autostart, portal capture.
{
  lib,
  stdenv,
  fetchurl,
  fetchNpmDeps,
  fetchPnpmDeps,
  npmConfigHook,
  pnpmConfigHook,
  pnpm,
  nodejs_22,
  python3,
  makeWrapper,
  copyDesktopItems,
  makeDesktopItem,
  unzip,
  autoPatchelfHook,
  libGL,
  libxkbcommon,
  systemd,
  xorg,
  gtk3,
  nss,
  nspr,
  at-spi2-atk,
  cups,
  dbus,
  libdrm,
  mesa,
  pango,
  cairo,
  alsa-lib,
  libxshmfence,
  xdotool,
}:

let
  version = (builtins.fromJSON (builtins.readFile ../desktop/package.json)).version;
  electronZip = fetchurl {
    url = "https://github.com/electron/electron/releases/download/v43.8.4/electron-v43.8.4-linux-x64.zip";
    hash = "sha256-lE7OuFjUG83yzXQWB/J8q50hhexiKctW4wVrz5bj0WI=";
  };
in
stdenv.mkDerivation (finalAttrs: {
  pname = "loki-desktop";
  inherit version;
  src = ../.;

  npmDeps = fetchNpmDeps {
    src = ../desktop;
    hash = "sha256-7FXmeIfN232KV3BWWqrlzv2fQLzGX2oUZZ5WwpQRKHE=";
  };

  pnpmDeps = fetchPnpmDeps {
    pname = "loki-root";
    inherit version;
    src = ../.;
    fetcherVersion = 5;
    hash = "sha256-g7iFaSaftzY4JcyrfXd6fh88g23tSicOE+ZYoBDZX7g=";
  };

  nativeBuildInputs = [
    nodejs_22
    python3
    npmConfigHook
    pnpmConfigHook
    pnpm
    makeWrapper
    copyDesktopItems
    unzip
    autoPatchelfHook
  ];

  buildInputs = [
    libGL
    libxkbcommon
    systemd
    gtk3
    nss
    nspr
    at-spi2-atk
    cups
    dbus
    libdrm
    mesa
    pango
    cairo
    alsa-lib
    libxshmfence
    xorg.libX11
    xorg.libXcomposite
    xorg.libXdamage
    xorg.libXext
    xorg.libXfixes
    xorg.libXrandr
    xorg.libxcb
  ];

  desktopItems = [
    (makeDesktopItem {
      name = "loki-desktop";
      desktopName = "Loki Desktop";
      comment = "See and control this computer from Loki";
      exec = "loki-desktop";
      icon = "loki-desktop";
      categories = [ "Development" ];
      startupWMClass = "loki-desktop";
    })
  ];

  # Root tree is needed: desktop main imports ../src and ../home.
  npmRoot = "desktop";

  ELECTRON_SKIP_BINARY_DOWNLOAD = "1";
  autoPatchelfIgnoreMissingDeps = [ "libc.musl-x86_64.so.1" ];

  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR
    mkdir -p desktop/node_modules/electron/dist
    unzip -q ${electronZip} -d desktop/node_modules/electron/dist
    chmod +x desktop/node_modules/electron/dist/electron
    # Root packages the desktop bundle resolves while compiling src/ and home/.
    pnpm install --offline --frozen-lockfile --ignore-scripts
    (cd desktop && npx electron-vite build)
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p $out/bin $out/lib/loki-desktop $out/share/loki-desktop \
      $out/share/icons/hicolor $out/share/applications
    cp -r desktop/node_modules/electron/dist/. $out/lib/loki-desktop/
    rm -rf $out/lib/loki-desktop/resources/default_app.asar $out/lib/loki-desktop/resources/app
    mkdir -p $out/lib/loki-desktop/resources/app
    cp -r desktop/out $out/lib/loki-desktop/resources/app/out
    cp desktop/package.json $out/lib/loki-desktop/resources/app/package.json
    cp -r desktop/resources $out/lib/loki-desktop/resources/app/resources
    cp desktop/resources/remote-host.html desktop/resources/remote-portal.py \
      $out/lib/loki-desktop/resources/
    cp -r desktop/node_modules $out/lib/loki-desktop/resources/app/node_modules
    for size in 16 22 24 32 48 64 128 256 512; do
      mkdir -p $out/share/icons/hicolor/''${size}x''${size}/apps
      if [ -f desktop/resources/icons/''${size}x''${size}.png ]; then
        cp desktop/resources/icons/''${size}x''${size}.png \
          $out/share/icons/hicolor/''${size}x''${size}/apps/loki-desktop.png
      else
        cp desktop/resources/icon.png \
          $out/share/icons/hicolor/''${size}x''${size}/apps/loki-desktop.png
      fi
    done
    # Electron treats a binary named `electron` as unpackaged, so DevTools open.
    mv $out/lib/loki-desktop/electron $out/lib/loki-desktop/loki-desktop
    makeWrapper $out/lib/loki-desktop/loki-desktop \
      $out/bin/loki-desktop \
      --set LOKI_DESKTOP_BIN $out/bin/loki-desktop \
      --prefix PATH : ${lib.makeBinPath [ (python3.withPackages (ps: [ ps.pygobject3 ])) xdotool ]} \
      --prefix LD_LIBRARY_PATH : ${lib.makeLibraryPath finalAttrs.buildInputs}
    runHook postInstall
  '';

  meta = {
    description = "Loki Desktop — local runtime, tray, and remote screen for Loki";
    homepage = "https://loki.orangecat.ch";
    license = lib.licenses.mit;
    platforms = [ "x86_64-linux" ];
    mainProgram = "loki-desktop";
  };
})
