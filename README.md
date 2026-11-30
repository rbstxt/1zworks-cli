# 1zworks CLI

Browse, play and download the works on [1zworks.com](https://1zworks.com) from the terminal.

```console
$ 1zworks
2026/11/13   0:49  goodbye-ghost-city        ⟡ “Goodbye, Ghost City”
2026/09/30   0:30  somato-labyrinth          ⟡ “Somato Labyrinth” by Silntke
...
$ 1zworks show ghost
$ 1zworks play ghost              # mpv, or the first player found
$ 1zworks play ghost -t           # inside the terminal
$ 1zworks play ghost -p iina      # any installed player
$ 1zworks download good-to-you
```

## Install

Needs Node.js 22 or later.

```sh
npm install -g 1zworks
npx 1zworks
```

With Nix:

```sh
nix run github:rbstxt/1zworks-cli
nix profile install github:rbstxt/1zworks-cli
```

`play` uses whichever video player is installed; `1zworks players` shows what it found. The Nix package brings its own mpv and uses it only when none is on `PATH`.

## Commands

| Command | |
|---|---|
| `1zworks list` | List all works. Also runs when no command is given. |
| `1zworks show <work>` | Details, credits and license |
| `1zworks play <work> [-p PLAYER] [-t] [-- <args>]` | Play at the highest quality. Arguments after `--` go to the player, e.g. `-- --loop`. |
| `1zworks players` | List the players 1zworks can use on this machine |
| `1zworks download <work> [-o DIR] [--force]` | Save the project file. Split files are joined, and every part and the result are checked against SHA-256. |
| `1zworks open <work>` | Open the work's page in the browser |

## Players

1zworks reads the work's HLS master playlist and hands the player its top variant, so every player starts at, and stays at, the highest quality.

| Platform | `-p` |
|---|---|
| All | `mpv` (default when installed), `vlc`, `ffplay` |
| macOS | `iina`, `quicktime` |
| Windows | `mpvnet`, `mpc-hc`, `mpc-be`, `potplayer`, `smplayer` |
| Linux | `celluloid`, `haruna`, `smplayer`, `totem`, `dragon` (also as Flatpak) |

Without `-p`, mpv is used if installed; otherwise the first player that `1zworks players` lists as found. GUI players open in their own window and the command returns; mpv and ffplay keep the terminal until they exit.

### In the terminal

`1zworks play <work> -t` draws the video in the terminal with mpv:

| Terminal | Drawn with |
|---|---|
| kitty, Ghostty | Kitty graphics protocol (full resolution) |
| iTerm2, WezTerm, foot, Konsole, Windows Terminal | Sixel, if your mpv was built with it |
| Anything else, or inside tmux | Coloured half blocks (`▄`) |

`--graphics kitty|sixel|blocks` overrides the guess. Homebrew's mpv has no sixel output, so sixel terminals fall back to blocks there.

`<work>` is a slug, a unique slug prefix or part of the title.

Data comes from [`catalog.v1.json`](https://1zworks.com/catalog.v1.json) ([schema](https://1zworks.com/catalog.schema.json)). `--catalog <url|path>` reads another copy.

## Development

```sh
pnpm install
pnpm check   # tsc, node --test, then the build into dist/
node src/cli.ts list   # Node 22.18+ runs the sources directly
```

The sources use only type syntax that Node can strip (`erasableSyntaxOnly`), and there are no runtime dependencies. npm gets the compiled `dist/`; the Nix package runs `src/` as is.

## License

The code in this repository is [MIT](LICENSE). The videos, project files and third-party material it fetches are not covered by it; each work's terms are shown by `1zworks show` and on its page.
