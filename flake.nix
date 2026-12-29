{
  description = "Loki Desktop";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" ];
      forAll = nixpkgs.lib.genAttrs systems;
      desktopFor =
        pkgs:
        pkgs.callPackage ./nix/desktop.nix {
          npmConfigHook = pkgs.npmHooks.npmConfigHook;
          fetchNpmDeps = pkgs.fetchNpmDeps;
          pnpmConfigHook = pkgs.pnpmConfigHook;
          fetchPnpmDeps = pkgs.fetchPnpmDeps;
          pnpm = pkgs.pnpm;
        };
    in
    {
      packages = forAll (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          desktop = desktopFor pkgs;
          default = self.packages.${system}.desktop;
        }
      );

      apps = forAll (system: {
        desktop = {
          type = "app";
          program = "${self.packages.${system}.desktop}/bin/loki-desktop";
        };
        default = self.apps.${system}.desktop;
      });

      nixosModules.desktop =
        { pkgs, ... }:
        {
          imports = [ ./nix/nixos-module.nix ];
          programs.loki-desktop.package = desktopFor pkgs;
        };
      nixosModules.default = self.nixosModules.desktop;

      checks = forAll (system: {
        desktop = self.packages.${system}.desktop;
      });
    };
}
