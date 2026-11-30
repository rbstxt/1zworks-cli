import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { CatalogError, parseCatalog, type Work } from '../src/catalog.ts'
import { assembleDownload, matchesPublishedFile, planDownload } from '../src/download.ts'
import { formatDate, formatDuration, formatList, formatSize, formatWork } from '../src/format.ts'
import { highestVariantUrl } from '../src/hls.ts'
import { PLAYERS, choosePlayer, playersFor, viaFlatpak, type Player } from '../src/players.ts'
import { detectGraphics, parseVideoOutputs, terminalMpvArgs } from '../src/terminal-video.ts'
import { resolveWork } from '../src/select.ts'

const fixturePath = new URL('./fixtures/catalog.v1.json', import.meta.url)
const fixture = readFileSync(fixturePath, 'utf8')
const { works } = parseCatalog(fixture)
const firstWork = () => {
  const [work] = works
  assert.ok(work)
  return work
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex')

/** A one-work catalog whose project file is `parts` joined. */
function catalogWithParts(fileName: string, parts: string[]): Work[] {
  const whole = parts.join('')
  return parseCatalog(
    JSON.stringify({
      schemaVersion: 1,
      works: [
        {
          slug: 't',
          title: 'T',
          url: 'https://example.test/t',
          date: '2026-01-01',
          durationSeconds: 1,
          category: 'c',
          tags: [],
          videoUrl: 'https://example.test/v.m3u8',
          projectFiles: parts.map((p, i) => ({ name: `p${i}`, url: `https://example.test/p${i}`, order: i + 1, sizeBytes: p.length, sha256: sha(p) })),
          projectDownload: { fileName, assembly: parts.length > 1 ? 'concatenate-in-order' : 'single-file', sizeBytes: whole.length, sha256: sha(whole) },
          credits: {},
          license: { name: 'L', url: 'https://example.test/l', scope: 's' },
        },
      ],
    }),
  ).works
}

async function* bytes(chunks: string[]): AsyncGenerator<Uint8Array> {
  for (const c of chunks) yield new TextEncoder().encode(c)
}

/** `bodies` are the chunks served for each part. */
async function download(catalog: Work[], bodies: string[][]): Promise<string> {
  const [work] = catalog
  assert.ok(work)
  const parts = planDownload(work)
  const out: Uint8Array[] = []
  let i = 0
  await assembleDownload(work, parts, {
    fetchPart: async () => bytes(bodies[i++] ?? []),
    write: async (chunk) => out.push(chunk),
  })
  return Buffer.concat(out).toString()
}

test('parses the published catalog, keeping credit order', () => {
  assert.ok(works.length > 0)
  assert.deepEqual(
    firstWork().credits.map(([key]) => key),
    ['music', 'fonts', 'assets', 'tools', 'inspiration'],
  )
  assert.ok(works.some((w) => w.projectDownload.assembly === 'concatenate-in-order' && w.projectFiles.length > 1))
})

test('rejects other schema versions and malformed works', () => {
  assert.throws(() => parseCatalog('{"schemaVersion":2,"works":[]}'), /schema version 2/)
  assert.throws(() => parseCatalog('{"schemaVersion":1,"works":[{"slug":1}]}'), CatalogError)
  assert.throws(() => parseCatalog('not json'), CatalogError)
})

test('resolves works by slug, prefix and title', () => {
  assert.equal(resolveWork(works, 'part').slug, 'part')
  assert.equal(resolveWork(works, 'goodb').slug, 'goodbye-ghost-city')
  assert.equal(resolveWork(works, 'GHOST CITY').slug, 'goodbye-ghost-city')
  assert.throws(() => resolveWork(works, 'fantro'), /fantro-for-particle/)
  assert.throws(() => resolveWork(works, 'zzz-nothing'), /no work matches/)
})

test('formats like the site', () => {
  assert.equal(formatDate('2026-05-29'), '2026/05/29')
  assert.equal(formatDuration(49.067), '0:49')
  assert.equal(formatDuration(59.6), '1:00')
  assert.equal(formatSize(13_780_397), '13.1 MiB')
  assert.equal(formatSize(2048), '2 KiB')
  assert.equal(formatList(works).split('\n').filter(Boolean).length, works.length)
  const text = formatWork(firstWork())
  assert.match(text, /\n {2}電ǂ鯨 - さよなら幽霊無人街（制作：玄米ねこまんま）\n/)
  assert.match(text, /\nMusic\n/)
  assert.doesNotMatch(text, /\nFonts\n/)
})

const stream = { url: 'https://example.test/1080p/index.m3u8', title: 'T' }

const player = (id: string): Player => {
  const found = PLAYERS.find((p) => p.id === id)
  assert.ok(found, id)
  return found
}

test('every player puts the stream URL in its command line', () => {
  for (const p of PLAYERS) {
    const launch = p.launch('/bin/player', stream, [])
    assert.ok(launch.args.includes(stream.url), p.id)
    assert.ok(p.platforms.length > 0, p.id)
  }
})

test('mpv keeps the highest bitrate, lets user args override, and ends with the URL', () => {
  const { args, attached } = player('mpv').launch('mpv', stream, ['--loop'])
  assert.equal(attached, true)
  assert.equal(args[0], '--hls-bitrate=max')
  assert.ok(args.indexOf('--loop') > args.indexOf('--force-media-title=T'))
  assert.deepEqual(args.slice(-2), ['--', stream.url])
})

test('GUI players detach; QuickTime gets the URL as an argument, not script text', () => {
  assert.equal(player('vlc').launch('vlc', stream, []).attached, false)
  const qt = player('quicktime').launch('', { ...stream, url: 'https://x.test/a"b' }, [])
  assert.equal(qt.command, 'osascript')
  assert.equal(qt.args.at(-1), 'https://x.test/a"b')
  assert.ok(qt.args.slice(0, -1).every((a) => !a.includes('x.test')))
  assert.equal(player('quicktime').acceptsArgs, false)
})

test('flatpak launches go through flatpak run', () => {
  const launch = viaFlatpak('org.videolan.VLC', player('vlc').launch('vlc', stream, []))
  assert.deepEqual(launch.args.slice(0, 2), ['run', 'org.videolan.VLC'])
  assert.equal(launch.command, 'flatpak')
})

test('each platform has its own player list, mpv first', () => {
  assert.deepEqual(
    ['darwin', 'win32', 'linux'].map((os) => playersFor(os)[0]?.id),
    ['mpv', 'mpv', 'mpv'],
  )
  assert.ok(playersFor('darwin').some((p) => p.id === 'iina'))
  assert.ok(!playersFor('linux').some((p) => p.id === 'quicktime'))
  assert.ok(playersFor('win32').some((p) => p.id === 'potplayer'))
})

test('auto picks the first installed player; a named one must be installed', () => {
  const candidates = playersFor('darwin')
  const find = (installed: string[]) => (p: Player) => (installed.includes(p.id) ? p.id : null)
  assert.equal(choosePlayer('auto', candidates, find(['vlc', 'iina'])).player.id, 'iina')
  assert.equal(choosePlayer('vlc', candidates, find(['vlc', 'iina'])).player.id, 'vlc')
  assert.throws(() => choosePlayer('auto', candidates, find([])), /no video player found/)
  assert.throws(() => choosePlayer('vlc', candidates, find(['iina'])), /not installed/)
  assert.throws(() => choosePlayer('potplayer', candidates, find([])), /unknown player/)
})

test('detects terminal graphics from the environment', () => {
  assert.equal(detectGraphics({ TERM: 'xterm-kitty' }), 'kitty')
  assert.equal(detectGraphics({ TERM_PROGRAM: 'ghostty' }), 'kitty')
  assert.equal(detectGraphics({ TERM_PROGRAM: 'iTerm.app' }), 'sixel')
  assert.equal(detectGraphics({ WT_SESSION: 'x' }), 'sixel')
  assert.equal(detectGraphics({ TERM_PROGRAM: 'Apple_Terminal' }), 'blocks')
  assert.equal(detectGraphics({ TERM: 'xterm-kitty', TMUX: '/tmp/tmux' }), 'blocks')
})

test('terminal mpv options fall back to blocks when the output is missing', () => {
  const outputs = parseVideoOutputs('Available video outputs:\n  libmpv           render API for libmpv\n  tct              true-color terminals\n  kitty            Kitty terminal graphics protocol\n')
  assert.deepEqual([...outputs], ['libmpv', 'tct', 'kitty'])
  assert.deepEqual(terminalMpvArgs('sixel', outputs, { COLORTERM: 'truecolor' }), {
    graphics: 'blocks',
    args: ['--vo=tct', '--really-quiet', '--profile=sw-fast', '--vo-tct-algo=half-blocks'],
  })
  assert.ok(terminalMpvArgs('blocks', outputs, {}).args.includes('--vo-tct-256=yes'))
  assert.ok(terminalMpvArgs('kitty', outputs, {}).args.includes('--vo-kitty-use-shm=yes'))
  assert.ok(!terminalMpvArgs('kitty', outputs, { SSH_CONNECTION: '1' }).args.includes('--vo-kitty-use-shm=yes'))
})

test('picks the highest-bandwidth HLS variant, whatever its position', () => {
  const master = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=529756,AVERAGE-BANDWIDTH=519708,RESOLUTION=256x144',
    '144p/index.m3u8',
    '#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=7224030,BANDWIDTH=7514680,RESOLUTION=1920x1080',
    '1080p/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=4500592,RESOLUTION=1280x720',
    '720p/index.m3u8',
    '',
  ].join('\n')
  const base = 'https://rbstxt.github.io/1zassets/videos/part/master.m3u8'
  assert.equal(highestVariantUrl(master, base), 'https://rbstxt.github.io/1zassets/videos/part/1080p/index.m3u8')
})

test('leaves master playlists it cannot reduce to mpv', () => {
  const base = 'https://example.test/master.m3u8'
  assert.equal(highestVariantUrl('<html>503</html>', base), null)
  assert.equal(highestVariantUrl('#EXTM3U\n#EXTINF:4,\nseg.ts\n', base), null)
  const separateAudio = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",URI="a.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="a"\nv.m3u8\n'
  assert.equal(highestVariantUrl(separateAudio, base), null)
})

test('every published work has a valid download plan', () => {
  for (const work of works) planDownload(work)
})

test('joins split parts in order, across chunk boundaries', async () => {
  const catalog = catalogWithParts('a.zip', ['hello ', 'world'])
  assert.equal(await download(catalog, [['hel', 'lo '], ['world']]), 'hello world')
})

test('rejects corrupted, truncated and oversized parts', async () => {
  const split = catalogWithParts('a.zip', ['hello ', 'world'])
  await assert.rejects(download(split, [['hello '], ['wOrld']]), /SHA-256/)
  const single = catalogWithParts('a.sb3', ['hello'])
  await assert.rejects(download(single, [['hell']]), /ended after/)
  await assert.rejects(download(single, [['hello!']]), /larger/)
})

test('refuses path-like file names', () => {
  for (const name of ['../x', 'a/b', 'a\\b', '.hidden', 'a\nb']) {
    const [work] = catalogWithParts(name, ['x'])
    assert.ok(work)
    assert.throws(() => planDownload(work), /unsafe/, name)
  }
})

test('recognises an already complete file', async () => {
  const [work] = catalogWithParts('a.sb3', ['hello'])
  assert.ok(work)
  assert.equal(await matchesPublishedFile(work, bytes(['he', 'llo'])), true)
  assert.equal(await matchesPublishedFile(work, bytes(['hellp'])), false)
})

test('cli lists and shows from a local catalog', async () => {
  const exec = promisify(execFile)
  const bin = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
  const catalog = fileURLToPath(fixturePath)
  // Node 22 before 22.18 warns that type stripping is experimental.
  const nodeFlags = ['--disable-warning=ExperimentalWarning']
  const list = await exec(process.execPath, [...nodeFlags, bin, '--catalog', catalog])
  assert.equal(list.stdout, formatList(works))
  const show = await exec(process.execPath, [...nodeFlags, bin, 'show', 'ghost', '--catalog', catalog])
  assert.equal(show.stdout, formatWork(firstWork()))
  await assert.rejects(exec(process.execPath, [...nodeFlags, bin, 'show', 'fantro', '--catalog', catalog]), (error) => {
    assert.ok(error instanceof Error && 'stderr' in error)
    assert.match(String(error.stderr), /^error: `fantro` matches several works/)
    return true
  })
})
