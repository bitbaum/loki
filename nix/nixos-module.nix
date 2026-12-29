# NixOS / Tlonix: screen and input for Loki, without a second agent.
#
# Tlonix already runs Loki's headless agent as the user service loki-agent
# (tlonix.loki). That agent and Loki Desktop both read the same key, and two
# agents for one computer fight over the work. When loki-agent is part of the
# system, this module starts only a per-user screen helper, tied to the
# graphical session. The helper talks to the existing agent. It does not poll
# for work and it does not send a second heartbeat.
#
# On a NixOS machine with no loki-agent, the module still starts Loki Desktop
# itself, which is the agent there.
{ config, lib, pkgs, ... }:
let
  cfg = config.programs.loki-desktop;
  existingAgent = lib.hasAttr "loki-agent" config.systemd.user.services;
in
{
  options.programs.loki-desktop = {
    enable = lib.mkEnableOption "Loki screen sharing";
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
      description = "Start the screen helper, or Loki Desktop, when the person logs in.";
    };
  };

  config = lib.mkIf cfg.enable {
    environment.systemPackages = [ cfg.package ];
    systemd.user.services.loki-screen-helper = lib.mkIf (cfg.autostart && existingAgent) {
      description = "Loki screen and input helper";
      wantedBy = [ "graphical-session.target" ];
      partOf = [ "graphical-session.target" ];
      after = [ "graphical-session.target" ];
      serviceConfig = {
        ExecStart = "${cfg.package}/bin/loki-desktop --screen-helper";
        Restart = "on-failure";
        # Portal access needs the user bus, the home folder and the display.
        # These options do not take those away.
        NoNewPrivileges = true;
        LockPersonality = true;
        RestrictRealtime = true;
        RestrictSUIDSGID = true;
        SystemCallArchitectures = "native";
        PrivateTmp = true;
      };
    };
    systemd.user.services.loki-desktop = lib.mkIf (cfg.autostart && !existingAgent) {
      description = "Loki Desktop";
      wantedBy = [ "graphical-session.target" ];
      partOf = [ "graphical-session.target" ];
      serviceConfig = {
        ExecStart = "${cfg.package}/bin/loki-desktop --background";
        Restart = "on-failure";
        NoNewPrivileges = true;
        LockPersonality = true;
        RestrictRealtime = true;
        RestrictSUIDSGID = true;
        SystemCallArchitectures = "native";
        PrivateTmp = true;
      };
    };
  };
}
