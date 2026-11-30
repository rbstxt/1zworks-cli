#!/usr/bin/env node
// @ts-check
import { spawn } from 'node:child_process'
import { createReadStream, readFileSync } from 'node:fs'
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { DEFAULT_CATALOG_URL, parseCatalog } from '../lib/catalog.js'
import { assembleDownload, matchesPublishedFile, planDownload } from '../lib/download.js'
import { formatList, formatSize, formatWork } from '../lib/format.js'
import { highestVariantUrl } from '../lib/hls.js'
import { mpvArgs } from '../lib/play.js'
import { resolveWork } from '../lib/select.js'

/** @typedef {import('../lib/catalog.js').Work} Work */

const HELP = `Browse, play and download 1zworks videos from the terminal

Usage: 1zworks [command] [options]

Commands:
  list                     List all works (the default)
  show <work>              Show details, credits and license
  play <work> [-- <args>]  Play in mpv at the highest quality; args after -- go to mpv
  download <work>          Save the project file, joining split parts and checking SHA-256
  open <work>              Open the work's page in the browser

Options:
  --catalog <url|path>     Catalog to read [default: ${DEFAULT_CATALOG_URL}]
  -o, --output <dir>       download: directory to save into [default: .]
  --force                  download: replace an existing file that does not match
  --mpv <path>             play: mpv executable [default: mpv]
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

/** @param {Work} work @param {string} mpv @param {string[]} extra */
async function play(work, mpv, extra) {
  // Any failure here leaves the choice to mpv with the master playlist.
  const streamUrl = await get(work.videoUrl)
    .then((response) => response.text())
    .then((text) => highestVariantUrl(text, work.videoUrl) ?? work.videoUrl)
    .catch(() => work.videoUrl)
  try {
    return await run(mpv, mpvArgs(work, streamUrl, extra), 'inherit')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new Error(`${mpv} not found; install mpv (https://mpv.io/installation/) or pass --mpv <path>`)
    }
    throw error
  }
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
      mpv: { type: 'string', default: 'mpv' },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'V', default: false },
    },
  })
  if (values.help) return void print(HELP)
  if (values.version) return void print(`${version()}\n`)

  const [command = 'list', query, ...extra] = positionals
  const commands = ['list', 'show', 'play', 'download', 'open']
  if (!commands.includes(command)) throw new Error(`unknown command \`${command}\`; run \`1zworks --help\``)
  if (extra.length) throw new Error(`unexpected argument \`${extra[0]}\``)
  if (passthrough.length && command !== 'play') throw new Error('arguments after `--` are only used by `play`')
  if (command !== 'list' && query === undefined) throw new Error(`\`1zworks ${command}\` needs a work; run \`1zworks list\``)

  const { works } = await loadCatalog(values.catalog)
  if (command === 'list' || query === undefined) return void print(formatList(works))
  const work = resolveWork(works, query)
  if (command === 'show') print(formatWork(work))
  if (command === 'play') process.exitCode = await play(work, values.mpv, passthrough)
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
