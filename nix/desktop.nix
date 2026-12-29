{ lib, stdenvNoCC, makeWrapper, electron, copyDesktopItems, makeDesktopItem }:

let
  version = (builtins.fromJSON (builtins.readFile ../desktop/package.json)).version;
in
stdenvNoCC.mkDerivation {
  pname = "loki-desktop";
  inherit version;
  src = ../.;

  nativeBuildInputs = [ makeWrapper copyDesktopItems ];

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

  dontBuild = true;

  installPhase = ''
    runHook preInstall
    mkdir -p $out/bin $out/share/loki-desktop $out/share/icons/hicolor \
      $out/share/applications $out/etc/xdg/autostart
    cp nix/main.js $out/share/loki-desktop/main.js
    cat > $out/share/loki-desktop/package.json <<EOF
    { "name": "loki-desktop", "version": "${version}", "main": "main.js" }
    EOF
    for size in 16 22 24 32 48 64 128 256 512; do
      mkdir -p $out/share/icons/hicolor/''${size}x''${size}/apps
      if [ -f desktop/resources/icons/''${size}x''${size}.png ]; then
        cp desktop/resources/icons/''${size}x''${size}.png $out/share/icons/hicolor/''${size}x''${size}/apps/loki-desktop.png
      else
        cp desktop/resources/icon.png $out/share/icons/hicolor/''${size}x''${size}/apps/loki-desktop.png
      fi
    done
    makeWrapper ${electron}/bin/electron $out/bin/loki-desktop \
      --add-flags "$out/share/loki-desktop" \
      --set LOKI_WEB_URL "https://loki.orangecat.ch"
    # Autostart is optional: the NixOS module writes the user service.
    cat > $out/etc/xdg/autostart/loki-desktop.desktop <<EOF
    [Desktop Entry]
    Type=Application
    Name=Loki Desktop
    Exec=$out/bin/loki-desktop --background
    X-GNOME-Autostart-enabled=true
    EOF
    runHook postInstall
  '';

  meta = {
    description = "Loki Desktop — local runtime and remote screen for Loki";
    homepage = "https://loki.orangecat.ch";
    license = lib.licenses.mit;
    platforms = lib.platforms.linux;
    mainProgram = "loki-desktop";
  };
}
