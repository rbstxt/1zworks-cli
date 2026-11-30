# 1zworks CLI

Browse, play and download the works on [1zworks.com](https://1zworks.com) from the terminal.

```console
$ 1zworks
2026/11/13   0:49  goodbye-ghost-city        ⟡ “Goodbye, Ghost City”
2026/09/30   0:30  somato-labyrinth          ⟡ “Somato Labyrinth” by Silntke
...
$ 1zworks show ghost
$ 1zworks play ghost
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

`play` needs [mpv](https://mpv.io/installation/). The Nix package brings its own mpv and uses it only when none is on `PATH`.

## Commands

| Command | |
|---|---|
| `1zworks list` | List all works. Also runs when no command is given. |
| `1zworks show <work>` | Details, credits and license |
| `1zworks play <work> [-- <mpv args>]` | Play in mpv at the highest quality (`--hls-bitrate=max`). Arguments after `--` go to mpv, e.g. `-- --loop`. |
| `1zworks download <work> [-o DIR] [--force]` | Save the project file. Split files are joined, and every part and the result are checked against SHA-256. |
| `1zworks open <work>` | Open the work's page in the browser |

`<work>` is a slug, a unique slug prefix or part of the title.

Data comes from [`catalog.v1.json`](https://1zworks.com/catalog.v1.json) ([schema](https://1zworks.com/catalog.schema.json)). `--catalog <url|path>` reads another copy.

## Development

```sh
pnpm install
pnpm check   # tsc over the JSDoc types, then node --test
```

The code is plain JavaScript checked by TypeScript, so it runs without a build step and has no runtime dependencies.

## License

The code in this repository is [MIT](LICENSE). The videos, project files and third-party material it fetches are not covered by it; each work's terms are shown by `1zworks show` and on its page.
