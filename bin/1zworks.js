#!/usr/bin/env node
// @ts-check
import { execFile, spawn } from 'node:child_process'
import { createReadStream, readFileSync } from 'node:fs'
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { DEFAULT_CATALOG_URL, parseCatalog } from '../lib/catalog.js'
import { assembleDownload, matchesPublishedFile, planDownload } from '../lib/download.js'
import { formatList, formatSize, formatWork } from '../lib/format.js'
import { highestVariantUrl } from '../lib/hls.js'
import { locate } from '../lib/locate.js'
import { PLAYERS, choosePlayer, playersFor, viaFlatpak } from '../lib/players.js'
import { resolveWork } from '../lib/select.js'
import { GRAPHICS, detectGraphics, isGraphics, parseVideoOutputs, terminalMpvArgs } from '../lib/terminal-video.js'

/** @typedef {import('../lib/catalog.js').Work} Work */

const HELP = `Browse, play and download 1zworks videos from the terminal

Usage: 1zworks [command] [options]

Commands:
  list                     List all works (the default)
  show <work>              Show details, credits and license
  play <work> [-- <args>]  Play at the highest quality; args after -- go to the player
  download <work>          Save the project file, joining split parts and checking SHA-256
  open <work>              Open the work's page in the browser
  players                  List the video players 1zworks can use here

Options:
  --catalog <url|path>     Catalog to read [default: ${DEFAULT_CATALOG_URL}]
  -o, --output <dir>       download: directory to save into [default: .]
  --force                  download: replace an existing file that does not match
  -p, --player <name>      play: mpv, iina, vlc, quicktime, ... (see \`players\`) [default: auto]
  -t, --terminal           play: draw the video inside this terminal (needs mpv)
  --graphics <mode>        play -t: ${GRAPHICS.join(', ')} [default: detected]
  --mpv <path>             play: mpv executable to use for mpv and -t
  -h, --help               Show this help
  -V, --version            Show the version

<work> is a slug, a unique slug prefix or part of the title.
`

/** @returns {string} */
function version() {
  /** @type {unknown} */
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  return typeof pkg === 'object' && pkg !== null && 'version' in pkg && typeof pkg.version === 'string' ? pkg.version : 'unknown'
}

const userAgent = () => `1zworks-cli/${version()} (+https://github.com/rbstxt/1zworks-cli)`

/** @param {string} url */
async function get(url) {
  const response = await fetch(url, { headers: { 'User-Agent': userAgent() } })
  if (!response.ok || !response.body) throw new Error(`fetching ${url}: HTTP ${response.status}`)
  return response
}

/** @param {string} source */
async function loadCatalog(source) {
  const text = /^https?:\/\//.test(source) ? await (await get(source)).text() : await readFile(source, 'utf8')
  return parseCatalog(text)
}

/** @param {string} text */
function print(text) {
  process.stdout.write(text)
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {import('node:child_process').StdioOptions} stdio
 * @returns {Promise<number>}
 */
function run(command, args, stdio) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio })
    child.on('error', reject)
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)))
  })
}

const system = () => ({ platform: process.platform, env: process.env, home: os.homedir() })

/**
 * The top HLS variant, so the quality does not depend on each player's own
 * adaptive logic. Any failure leaves the choice to the player.
 * @param {Work} work
 */
async function streamUrl(work) {
  return get(work.videoUrl)
    .then((response) => response.text())
    .then((text) => highestVariantUrl(text, work.videoUrl) ?? work.videoUrl)
    .catch(() => work.videoUrl)
}

/** @param {string | undefined} override */
function findMpv(override) {
  const mpv = PLAYERS.find((p) => p.id === 'mpv')
  if (!mpv) throw new Error('mpv is missing from the player table')
  if (override) return { player: mpv, found: /** @type {const} */ ({ kind: 'exe', path: override }) }
  const found = locate(mpv, system())
  if (!found) throw new Error('mpv not found; install mpv (https://mpv.io/installation/) or pass --mpv <path>')
  return { player: mpv, found }
}

/**
 * @param {Work} work
 * @param {{ player: string, terminal: boolean, graphics?: string, mpv?: string }} options
 * @param {string[]} extra
 * @returns {Promise<number>}
 */
async function play(work, options, extra) {
  const terminal = options.terminal || options.player === 'terminal'
  if (options.graphics !== undefined && !isGraphics(options.graphics)) {
    throw new Error(`--graphics must be one of ${GRAPHICS.join(', ')}`)
  }
  if (options.graphics !== undefined && !terminal) throw new Error('--graphics only applies to `play --terminal`')
  const candidates = playersFor(process.platform)
  const { player, found } =
    terminal || options.player === 'mpv' || (options.player === 'auto' && options.mpv)
      ? findMpv(options.mpv)
      : choosePlayer(options.player, candidates, (p) => locate(p, system()))
  if (extra.length && player.acceptsArgs === false) throw new Error(`${player.label} does not take extra arguments`)

  const stream = { url: await streamUrl(work), title: work.title }
  const exe = found.kind === 'exe' ? found.path : player.id
  let launch = player.launch(exe, stream, extra)
  if (found.kind === 'flatpak') launch = viaFlatpak(found.id, launch)

  if (terminal) {
    if (!process.stdout.isTTY) throw new Error('`play --terminal` needs an interactive terminal')
    const help = await promisify(execFile)(exe, ['--vo=help']).then(({ stdout }) => stdout, () => '')
    const wanted = options.graphics !== undefined && isGraphics(options.graphics) ? options.graphics : detectGraphics(process.env)
    const { graphics, args } = terminalMpvArgs(wanted, parseVideoOutputs(help), process.env)
    if (graphics !== wanted) process.stderr.write(`this mpv cannot draw ${wanted}; using ${graphics}\n`)
    // Terminal options go first so arguments after -- can still override them.
    launch = { ...launch, args: [...args, ...launch.args] }
  }

  if (!launch.attached) {
    await new Promise((resolve, reject) => {
      const child = spawn(launch.command, launch.args, { stdio: 'ignore', detached: true })
      child.once('error', reject)
      child.once('spawn', () => {
        child.unref()
        resolve(undefined)
      })
    })
    process.stderr.write(`opened ${work.slug} in ${player.label}\n`)
    return 0
  }
  return run(launch.command, launch.args, 'inherit')
}

function listPlayers() {
  const rows = playersFor(process.platform).map((p) => {
    const found = locate(p, system())
    const where = found === null ? '-' : found.kind === 'exe' ? found.path : `flatpak ${found.id}`
    return [p.id, p.label, where]
  })
  const mpv = rows.find(([id]) => id === 'mpv')
  rows.push(['terminal', 'mpv in this terminal (-t)', mpv?.[2] ?? '-'])
  const w0 = Math.max(...rows.map((r) => r[0]?.length ?? 0))
  const w1 = Math.max(...rows.map((r) => r[1]?.length ?? 0))
  return rows.map(([id = '', label = '', where = '']) => `${id.padEnd(w0)}  ${label.padEnd(w1)}  ${where}\n`).join('')
}

/** @param {string} file */
async function exists(file) {
  return stat(file).then(
    () => true,
    () => false,
  )
}

/** @param {Work} work @param {string} dir @param {boolean} force */
async function download(work, dir, force) {
  const parts = planDownload(work)
  const name = work.projectDownload.fileName
  const target = path.join(dir, name)
  if (await exists(target)) {
    if (await matchesPublishedFile(work, createReadStream(target))) {
      process.stderr.write(`${target} is already downloaded and verified\n`)
      return
    }
    if (!force) throw new Error(`${target} exists and differs from the published file; pass --force to replace it`)
  }
  await mkdir(dir, { recursive: true })
  const temp = path.join(dir, `.${name}.1zworks-download`)
  const cleanup = () => rm(temp, { force: true })
  const onSignal = () => void cleanup().finally(() => process.exit(130))
  process.once('SIGINT', onSignal)
  const handle = await open(temp, 'w')
  try {
    await assembleDownload(work, parts, {
      fetchPart: async (part) => {
        const { body } = await get(part.url)
        if (!body) throw new Error(`fetching ${part.url}: empty response`)
        return body
      },
      write: (chunk) => handle.write(chunk),
      onPart: (i, part) => process.stderr.write(`[${i + 1}/${parts.length}] ${part.name} (${formatSize(part.sizeBytes)})\n`),
    })
    await handle.sync()
    await handle.close()
    await rename(temp, target)
  } catch (error) {
    await handle.close().catch(() => {})
    await cleanup()
    throw error
  } finally {
    process.off('SIGINT', onSignal)
  }
  process.stderr.write(`saved ${target} (SHA-256 verified)\n`)
}

/** @param {string} url */
async function openInBrowser(url) {
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['explorer.exe', [url]]
        : ['xdg-open', [url]]
  const code = await run(command, args, 'ignore')
  // explorer.exe exits with 1 even when it opens the URL.
  if (code !== 0 && process.platform !== 'win32') throw new Error(`could not open ${url}`)
}

/** @param {string[]} argv */
async function main(argv) {
  const separator = argv.indexOf('--')
  const own = separator === -1 ? argv : argv.slice(0, separator)
  const passthrough = separator === -1 ? [] : argv.slice(separator + 1)
  const { values, positionals } = parseArgs({
    args: own,
    allowPositionals: true,
    options: {
      catalog: { type: 'string', default: DEFAULT_CATALOG_URL },
      output: { type: 'string', short: 'o', default: '.' },
      force: { type: 'boolean', default: false },
      player: { type: 'string', short: 'p', default: 'auto' },
      terminal: { type: 'boolean', short: 't', default: false },
      graphics: { type: 'string' },
      mpv: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'V', default: false },
    },
  })
  if (values.help) return void print(HELP)
  if (values.version) return void print(`${version()}\n`)

  const [command = 'list', query, ...extra] = positionals
  const commands = ['list', 'show', 'play', 'download', 'open', 'players']
  if (!commands.includes(command)) throw new Error(`unknown command \`${command}\`; run \`1zworks --help\``)
  if (extra.length) throw new Error(`unexpected argument \`${extra[0]}\``)
  if (passthrough.length && command !== 'play') throw new Error('arguments after `--` are only used by `play`')
  if (command === 'players') {
    if (query !== undefined) throw new Error(`unexpected argument \`${query}\``)
    return void print(listPlayers())
  }
  if (command !== 'list' && query === undefined) throw new Error(`\`1zworks ${command}\` needs a work; run \`1zworks list\``)

  const { works } = await loadCatalog(values.catalog)
  if (command === 'list' || query === undefined) return void print(formatList(works))
  const work = resolveWork(works, query)
  if (command === 'show') print(formatWork(work))
  if (command === 'play') process.exitCode = await play(work, values, passthrough)
  if (command === 'download') await download(work, values.output, values.force)
  if (command === 'open') await openInBrowser(work.url)
}

// `1zworks list | head` closes the pipe early; that is not an error.
process.stdout.on('error', (error) => {
  if ('code' in error && error.code === 'EPIPE') process.exit(0)
  throw error
})

main(process.argv.slice(2)).catch((/** @type {unknown} */ error) => {
  process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
