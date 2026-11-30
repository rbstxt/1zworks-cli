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
        # Node runs the TypeScript sources directly (type stripping), so there
        # is no build step and no npm dependency hash.
        default = pkgs.stdenvNoCC.mkDerivation {
          pname = pkgJson.name;
          version = pkgJson.version;
          src = pkgs.lib.fileset.toSource {
            root = ./.;
            fileset = pkgs.lib.fileset.unions [
              ./src
              ./test
              ./package.json
              ./LICENSE
            ];
          };
          nativeBuildInputs = [ pkgs.makeWrapper ];
          nativeCheckInputs = [ pkgs.nodejs_24 ];
          doCheck = true;
          checkPhase = ''
            runHook preCheck
            node --test test/*.test.ts
            runHook postCheck
          '';
          # Not under node_modules: Node refuses to strip types there.
          installPhase = ''
            runHook preInstall
            dest=$out/share/1zworks
            mkdir -p $dest
            cp -r src package.json LICENSE $dest/
            # --suffix keeps a user's own mpv first on PATH.
            makeWrapper ${pkgs.nodejs_24}/bin/node $out/bin/1zworks \
              --add-flags "--disable-warning=ExperimentalWarning $dest/src/cli.ts" \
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
            pkgs.nodejs_24
            pkgs.pnpm
            pkgs.mpv
          ];
        };
      });
    };
}
