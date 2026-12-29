# NixOS: Loki Desktop as the local agent.
#
# Tlonix already runs Loki's headless agent as the user service loki-agent
# (tlonix.loki). That agent and Loki Desktop both read the same key, and two
# agents for one computer fight over the work. When loki-agent is part of the
# system, this module installs the package and does not start Loki Desktop.
# Screen sharing for that existing agent is a later change.
#
# On a NixOS machine with no loki-agent, the module starts Loki Desktop
# itself, which is the agent there.
{ config, lib, pkgs, ... }:
let
  cfg = config.programs.loki-desktop;
  existingAgent = lib.hasAttr "loki-agent" config.systemd.user.services;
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
      description = "Start Loki Desktop when the person logs in, unless loki-agent is already there.";
    };
  };

  config = lib.mkIf cfg.enable {
    environment.systemPackages = [ cfg.package ];
    systemd.user.services.loki-desktop = lib.mkIf (cfg.autostart && !existingAgent) {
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
