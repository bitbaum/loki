{
  description = "Loki Desktop";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-24.11";

  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" ];
      forAll = nixpkgs.lib.genAttrs systems;
    in {
      packages = forAll (system:
        let pkgs = nixpkgs.legacyPackages.${system};
        in {
          desktop = pkgs.callPackage ./nix/desktop.nix { };
          default = self.packages.${system}.desktop;
        });

      apps = forAll (system: {
        desktop = {
          type = "app";
          program = "${self.packages.${system}.desktop}/bin/loki-desktop";
        };
        default = self.apps.${system}.desktop;
      });

      nixosModules.desktop = import ./nix/nixos-module.nix;
      nixosModules.default = self.nixosModules.desktop;

      checks = forAll (system: {
        desktop = self.packages.${system}.desktop;
      });
    };
}
