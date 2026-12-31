# Full Loki Desktop: electron-vite build of desktop/, wrapped with Electron 43.
# Tray, autostart, and the local agent runtime.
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
  xdotool,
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
  pipewire,
  gst_all_1,
}:

let
  version = (builtins.fromJSON (builtins.readFile ../desktop/package.json)).version;
  # The capture helper's Python: the desktop bindings, and through
  # giTypelibs below, GStreamer's own.
  portalPython = python3.withPackages (ps: [ ps.pygobject3 ]);
  electronZip = fetchurl {
    url = "https://github.com/electron/electron/releases/download/v43.8.4/electron-v43.8.4-linux-x64.zip";
    hash = "sha256-lE7OuFjUG83yzXQWB/J8q50hhexiKctW4wVrz5bj0WI=";
  };
in
stdenv.mkDerivation (finalAttrs: {
  pname = "loki-desktop";
  inherit version;
  src = ../.;

  # fdsink is in GStreamer core, outside the base and good plugin sets.
  gstPlugins = lib.makeSearchPath "lib/gstreamer-1.0" [
    gst_all_1.gstreamer.out
    gst_all_1.gst-plugins-base
    gst_all_1.gst-plugins-good
    pipewire
  ];

  # The helper encodes frames in its own process, through GStreamer's
  # Python binding. Without this path it falls back to gst-launch-1.0.
  giTypelibs = lib.makeSearchPath "lib/girepository-1.0" [
    gst_all_1.gstreamer.out
  ];

  npmDeps = fetchNpmDeps {
    src = ../desktop;
    hash = "sha256-FQSJ0jfy/BFIOOuHGYVOsxvAD7lM9teyJejThKN9x4M=";
  };

  # Only the packages the desktop bundle resolves. The root lockfile is not
  # an input, so an unrelated app dependency change does not move this hash.
  pnpmDeps = fetchPnpmDeps {
    pname = "loki-desktop-deps";
    inherit version;
    src = ../nix/desktop-deps;
    fetcherVersion = 5;
    hash = "sha256-h6FUlVcPlgUCk21OEbXGkfMfQWCTuN6KhNGdLq0UhqI=";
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
    pipewire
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
      comment = "Loki Desktop";
      exec = "loki-desktop";
      icon = "loki-desktop";
      categories = [ "Development" ];
      startupWMClass = "loki-desktop";
    })
  ];

  # desktop/ installs from its own package-lock.json. The packages src/ and
  # home/ import come from nix/desktop-deps, not the root pnpm lockfile.
  npmRoot = "desktop";
  pnpmRoot = "nix/desktop-deps";

  ELECTRON_SKIP_BINARY_DOWNLOAD = "1";
  autoPatchelfIgnoreMissingDeps = [ "libc.musl-x86_64.so.1" ];

  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR
    mkdir -p desktop/node_modules/electron/dist
    unzip -q ${electronZip} -d desktop/node_modules/electron/dist
    chmod +x desktop/node_modules/electron/dist/electron
    # electron-vite resolves src/ and home/ imports from the repo root.
    # Those packages were installed in nix/desktop-deps by pnpmConfigHook.
    mkdir -p node_modules
    dep_modules=nix/desktop-deps/node_modules
    for entry in "$dep_modules"/* "$dep_modules"/@*/*; do
      [ -e "$entry" ] || continue
      name=''${entry#"$dep_modules"/}
      case "$name" in
        .*) continue ;;
        @*/*) ;;
        @*) continue ;;
      esac
      mkdir -p "node_modules/$(dirname "$name")"
      ln -sfn "$PWD/$entry" "node_modules/$name"
    done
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
    # Packaged Electron reads process.resourcesPath, which is this directory.
    # The window and the tray look for icon.png and tray-icon.png there.
    cp -r desktop/resources/. $out/lib/loki-desktop/resources/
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
      --prefix PATH : ${lib.makeBinPath [ portalPython dbus xdotool gst_all_1.gstreamer ]} \
      --prefix GST_PLUGIN_PATH : ${finalAttrs.gstPlugins} \
      --prefix GI_TYPELIB_PATH : ${finalAttrs.giTypelibs} \
      --prefix LD_LIBRARY_PATH : ${lib.makeLibraryPath finalAttrs.buildInputs}
    # Electron's Wayland capture loads libpipewire at runtime. The wrapper
    # must be able to find it, or the screen share fails on NixOS.
    grep -q pipewire $out/bin/loki-desktop
    grep -q 'gstreamer-1.0' $out/bin/loki-desktop
    grep -q 'girepository-1.0' $out/bin/loki-desktop
    test -e ${pipewire}/lib/gstreamer-1.0/libgstpipewire.so
    # Exercise the packaged encoder and output path without a display.
    (
      export GST_PLUGIN_PATH="${finalAttrs.gstPlugins}"
      export GST_REGISTRY="$TMPDIR/loki-test-registry.bin"
      ${lib.getBin gst_all_1.gstreamer}/bin/gst-inspect-1.0 pipewiresrc >/dev/null
      ${lib.getBin gst_all_1.gstreamer}/bin/gst-launch-1.0 -q videotestsrc num-buffers=1 \
        ! videoconvert ! jpegenc ! fdsink fd=1 > "$TMPDIR/loki-test.jpg"
      test -s "$TMPDIR/loki-test.jpg"
    )
    # The path a session takes: the helper itself, with the wrapper's search
    # paths, encoding a test picture in its own process. No display needed.
    (
      export GST_PLUGIN_PATH="${finalAttrs.gstPlugins}"
      export GI_TYPELIB_PATH="${finalAttrs.giTypelibs}"
      export GST_REGISTRY="$TMPDIR/loki-test-registry.bin"
      helper=$out/lib/loki-desktop/resources/remote-portal.py
      ${portalPython}/bin/python3 "$helper" probe | grep -q '"path": "in-process"'
      ${portalPython}/bin/python3 "$helper" selftest > "$TMPDIR/loki-frames.bin"
      ${portalPython}/bin/python3 -c 'import struct, sys; d = open(sys.argv[1], "rb").read(); n = struct.unpack(">I", d[:4])[0]; f = d[4:4 + n]; assert len(f) == n and f[:2] == b"\xff\xd8" and f[-2:] == b"\xff\xd9", "no whole JPEG frame"' "$TMPDIR/loki-frames.bin"
    )
    runHook postInstall
  '';

  meta = {
    description = "Loki Desktop — local runtime and tray for Loki";
    homepage = "https://loki.orangecat.ch";
    license = lib.licenses.mit;
    platforms = [ "x86_64-linux" ];
    mainProgram = "loki-desktop";
  };
})
