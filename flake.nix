{
  description = "Browse, play and download 1zworks videos and project files from the terminal";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
      pkgJson = builtins.fromJSON (builtins.readFile ./package.json);
    in
    {
      packages = forAllSystems (pkgs: {
        # No runtime dependencies, so no npm dependency hash is needed.
        default = pkgs.stdenvNoCC.mkDerivation {
          pname = pkgJson.name;
          version = pkgJson.version;
          src = pkgs.lib.fileset.toSource {
            root = ./.;
            fileset = pkgs.lib.fileset.unions [
              ./bin
              ./lib
              ./test
              ./package.json
              ./LICENSE
            ];
          };
          nativeBuildInputs = [ pkgs.makeWrapper ];
          nativeCheckInputs = [ pkgs.nodejs ];
          doCheck = true;
          checkPhase = ''
            runHook preCheck
            node --test
            runHook postCheck
          '';
          installPhase = ''
            runHook preInstall
            dest=$out/lib/node_modules/1zworks
            mkdir -p $dest
            cp -r bin lib package.json LICENSE $dest/
            # --suffix keeps a user's own mpv first on PATH.
            makeWrapper ${pkgs.nodejs}/bin/node $out/bin/1zworks \
              --add-flags $dest/bin/1zworks.js \
              --suffix PATH : ${pkgs.lib.makeBinPath [ pkgs.mpv ]}
            runHook postInstall
          '';
          meta = {
            description = pkgJson.description;
            homepage = "https://1zworks.com";
            license = pkgs.lib.licenses.mit;
            mainProgram = "1zworks";
          };
        };
      });

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [
            pkgs.nodejs
            pkgs.pnpm
            pkgs.mpv
          ];
        };
      });
    };
}
