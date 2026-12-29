# NixOS / Tlonix module: the full Loki Desktop agent, with optional autostart.
{ config, lib, pkgs, ... }:
let
  cfg = config.programs.loki-desktop;
in
{
  options.programs.loki-desktop = {
    enable = lib.mkEnableOption "Loki Desktop";
    package = lib.mkOption {
      type = lib.types.package;
      default = pkgs.callPackage ./desktop.nix {
        npmConfigHook = pkgs.npmHooks.npmConfigHook;
        fetchNpmDeps = pkgs.fetchNpmDeps;
        pnpmConfigHook = pkgs.pnpmConfigHook;
        fetchPnpmDeps = pkgs.fetchPnpmDeps;
        pnpm = pkgs.pnpm;
      };
      description = "The Loki Desktop package.";
    };
    autostart = lib.mkOption {
      type = lib.types.bool;
      default = true;
      description = "Start Loki Desktop when the person logs in.";
    };
  };

  config = lib.mkIf cfg.enable {
    environment.systemPackages = [ cfg.package ];
    systemd.user.services.loki-desktop = lib.mkIf cfg.autostart {
      description = "Loki Desktop";
      wantedBy = [ "graphical-session.target" ];
      partOf = [ "graphical-session.target" ];
      serviceConfig = {
        ExecStart = "${cfg.package}/bin/loki-desktop --background";
        Restart = "on-failure";
      };
    };
  };
}
