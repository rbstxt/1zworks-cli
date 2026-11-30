// @ts-check
import { createHash } from 'node:crypto'

/** @typedef {import('./catalog.js').Work} Work */
/** @typedef {import('./catalog.js').ProjectFile} ProjectFile */

// The name comes from the network and becomes a local path.
/** @param {string} name */
function isSafeFileName(name) {
  return name !== '' && !name.startsWith('.') && !/[/\\\u0000-\u001f\u007f]/.test(name)
}

/**
 * Checks the catalog's download description before any byte is fetched and
 * returns the parts in concatenation order.
 * @param {Work} work
 * @returns {ProjectFile[]}
 */
export function planDownload(work) {
  const download = work.projectDownload
  if (!isSafeFileName(download.fileName)) throw new Error(`refusing unsafe project file name ${JSON.stringify(download.fileName)}`)
  const parts = [...work.projectFiles].sort((a, b) => a.order - b.order)
  if (!parts.length) throw new Error('work has no project files')
  parts.forEach((part, i) => {
    if (part.order !== i + 1) throw new Error(`project file parts are not numbered 1..${parts.length}`)
  })
  if (download.assembly === 'single-file' && parts.length !== 1) {
    throw new Error(`single-file download lists ${parts.length} parts`)
  }
  const total = parts.reduce((sum, p) => sum + p.sizeBytes, 0)
  if (total !== download.sizeBytes) throw new Error(`parts add up to ${total} bytes, expected ${download.sizeBytes}`)
  return parts
}

/**
 * Streams every part to `write` in order, checking each part's size and
 * SHA-256 and the digest of the assembled bytes.
 * @param {Work} work
 * @param {ProjectFile[]} parts from planDownload
 * @param {object} io
 * @param {(part: ProjectFile) => Promise<AsyncIterable<Uint8Array>>} io.fetchPart
 * @param {(chunk: Uint8Array) => Promise<unknown>} io.write
 * @param {(index: number, part: ProjectFile) => void} [io.onPart]
 */
export async function assembleDownload(work, parts, { fetchPart, write, onPart }) {
  const combined = createHash('sha256')
  for (const [index, part] of parts.entries()) {
    onPart?.(index, part)
    const hash = createHash('sha256')
    let received = 0
    for await (const chunk of await fetchPart(part)) {
      received += chunk.byteLength
      if (received > part.sizeBytes) throw new Error(`${part.name} is larger than the expected ${part.sizeBytes} bytes`)
      hash.update(chunk)
      combined.update(chunk)
      await write(chunk)
    }
    if (received !== part.sizeBytes) throw new Error(`${part.name} ended after ${received} of ${part.sizeBytes} bytes`)
    const digest = hash.digest('hex')
    if (digest !== part.sha256) throw new Error(`${part.name} has SHA-256 ${digest}, expected ${part.sha256}`)
  }
  const digest = combined.digest('hex')
  if (digest !== work.projectDownload.sha256) {
    throw new Error(`assembled file has SHA-256 ${digest}, expected ${work.projectDownload.sha256}`)
  }
}

/**
 * @param {Work} work
 * @param {AsyncIterable<Uint8Array>} bytes
 */
export async function matchesPublishedFile(work, bytes) {
  const hash = createHash('sha256')
  let size = 0
  for await (const chunk of bytes) {
    size += chunk.byteLength
    hash.update(chunk)
  }
  return size === work.projectDownload.sizeBytes && hash.digest('hex') === work.projectDownload.sha256
}
