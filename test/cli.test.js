// @ts-check
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { CatalogError, parseCatalog } from '../lib/catalog.js'
import { assembleDownload, matchesPublishedFile, planDownload } from '../lib/download.js'
import { formatDate, formatDuration, formatList, formatSize, formatWork } from '../lib/format.js'
import { highestVariantUrl } from '../lib/hls.js'
import { mpvArgs } from '../lib/play.js'
import { resolveWork } from '../lib/select.js'

const fixturePath = new URL('./fixtures/catalog.v1.json', import.meta.url)
const fixture = readFileSync(fixturePath, 'utf8')
const { works } = parseCatalog(fixture)
const firstWork = () => {
  const [work] = works
  assert.ok(work)
  return work
}

/** @param {string} text */
const sha = (text) => createHash('sha256').update(text).digest('hex')

/**
 * A one-work catalog whose project file is `parts` joined.
 * @param {string} fileName
 * @param {string[]} parts
 */
function catalogWithParts(fileName, parts) {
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

/** @param {string[]} chunks */
async function* bytes(chunks) {
  for (const c of chunks) yield new TextEncoder().encode(c)
}

/**
 * @param {import('../lib/catalog.js').Work[]} catalog
 * @param {string[][]} bodies chunks served for each part
 */
async function download(catalog, bodies) {
  const [work] = catalog
  assert.ok(work)
  const parts = planDownload(work)
  /** @type {Uint8Array[]} */
  const out = []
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

test('mpv gets the highest bitrate and the stream URL after --', () => {
  const work = firstWork()
  const args = mpvArgs(work, 'https://example.test/1080p/index.m3u8', ['--loop'])
  assert.deepEqual(args.slice(0, 1), ['--hls-bitrate=max'])
  assert.equal(args[2], '--loop')
  assert.deepEqual(args.slice(-2), ['--', 'https://example.test/1080p/index.m3u8'])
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
  const bin = fileURLToPath(new URL('../bin/1zworks.js', import.meta.url))
  const catalog = fileURLToPath(fixturePath)
  const list = await exec(process.execPath, [bin, '--catalog', catalog])
  assert.equal(list.stdout, formatList(works))
  const show = await exec(process.execPath, [bin, 'show', 'ghost', '--catalog', catalog])
  assert.equal(show.stdout, formatWork(firstWork()))
  await assert.rejects(exec(process.execPath, [bin, 'show', 'fantro', '--catalog', catalog]), (error) => {
    assert.ok(error instanceof Error && 'stderr' in error)
    assert.match(String(error.stderr), /^error: `fantro` matches several works/)
    return true
  })
})
