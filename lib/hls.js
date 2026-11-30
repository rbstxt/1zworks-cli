// @ts-check

/**
 * Picks the highest-bandwidth variant of an HLS master playlist.
 *
 * mpv's HLS demuxer (FFmpeg) opens every variant's init segment and first
 * segment at startup even with `--hls-bitrate=max`, so a master playlist
 * costs extra requests and startup time, and one failing low variant prints
 * errors. Playing the top variant directly avoids that.
 *
 * Returns null when the playlist cannot be handled this way, e.g. when audio
 * is a separate rendition (EXT-X-MEDIA) that the variant alone would lose.
 * @param {string} text master playlist
 * @param {string} baseUrl URL the playlist was loaded from
 * @returns {string | null}
 */
export function highestVariantUrl(text, baseUrl) {
  const lines = text.split(/\r?\n/).map((l) => l.trim())
  if (lines[0] !== '#EXTM3U' || lines.some((l) => l.startsWith('#EXT-X-MEDIA:'))) return null
  /** @type {{ bandwidth: number, uri: string } | null} */
  let best = null
  for (const [i, line] of lines.entries()) {
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue
    const bandwidth = Number(/(?:^|[:,])BANDWIDTH=(\d+)/.exec(line)?.[1])
    const uri = lines.slice(i + 1).find((l) => l && !l.startsWith('#'))
    if (!Number.isFinite(bandwidth) || !uri) return null
    if (!best || bandwidth > best.bandwidth) best = { bandwidth, uri }
  }
  if (!best) return null
  try {
    return new URL(best.uri, baseUrl).href
  } catch {
    return null
  }
}
