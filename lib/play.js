// @ts-check

/**
 * mpv arguments for a work. `--hls-bitrate=max` keeps the site's
 * highest-quality-by-default rule when `streamUrl` is a master playlist;
 * user arguments follow so they can override it.
 * @param {import('./catalog.js').Work} work
 * @param {string} streamUrl the work's master playlist or one of its variants
 * @param {string[]} extra
 */
export function mpvArgs(work, streamUrl, extra) {
  return ['--hls-bitrate=max', `--force-media-title=${work.title}`, ...extra, '--', streamUrl]
}
