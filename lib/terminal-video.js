// @ts-check

/** @typedef {'kitty' | 'sixel' | 'blocks'} Graphics */
/** @typedef {Record<string, string | undefined>} Env */

export const GRAPHICS = /** @type {const} */ (['kitty', 'sixel', 'blocks'])

/**
 * @param {string} value
 * @returns {value is Graphics}
 */
export function isGraphics(value) {
  return GRAPHICS.some((g) => g === value)
}

/**
 * Guesses the best image protocol from the environment. Terminals do not
 * advertise kitty graphics in a variable, so this is a list of known ones;
 * `--graphics` overrides it.
 * @param {Env} env
 * @returns {Graphics}
 */
export function detectGraphics(env) {
  const term = env.TERM ?? ''
  const program = env.TERM_PROGRAM ?? ''
  // tmux and screen drop image escapes unless passthrough is configured.
  if (env.TMUX || term.startsWith('screen') || term.startsWith('tmux')) return 'blocks'
  if (env.KITTY_WINDOW_ID || term === 'xterm-kitty' || program === 'ghostty' || term === 'xterm-ghostty') return 'kitty'
  if (
    program === 'iTerm.app' ||
    program === 'WezTerm' ||
    env.WEZTERM_EXECUTABLE ||
    env.KONSOLE_VERSION ||
    env.WT_SESSION ||
    term.startsWith('foot') ||
    term.startsWith('mlterm') ||
    term === 'contour'
  ) {
    return 'sixel'
  }
  return 'blocks'
}

/** `mpv --vo=help` lists one output per line, name first. @param {string} help */
export function parseVideoOutputs(help) {
  return new Set(
    help
      .split('\n')
      .map((line) => /^\s+([a-z0-9_-]+)\s/.exec(line)?.[1])
      .filter((name) => name !== undefined),
  )
}

/**
 * mpv options that draw video inside the terminal. Falls back to character
 * blocks when this mpv build lacks the wanted output (Homebrew's has no sixel).
 * @param {Graphics} wanted
 * @param {Set<string>} available from parseVideoOutputs
 * @param {Env} env
 * @returns {{ graphics: Graphics, args: string[] }}
 */
export function terminalMpvArgs(wanted, available, env) {
  const vo = { kitty: 'kitty', sixel: 'sixel', blocks: 'tct' }
  const graphics = available.has(vo[wanted]) ? wanted : 'blocks'
  // The status line and log messages would be drawn over the picture.
  const args = [`--vo=${vo[graphics]}`, '--really-quiet', '--profile=sw-fast']
  if (graphics === 'kitty' && !env.SSH_CONNECTION && !env.SSH_TTY) args.push('--vo-kitty-use-shm=yes')
  if (graphics === 'blocks') {
    args.push('--vo-tct-algo=half-blocks')
    const truecolor = /truecolor|24bit/i.test(env.COLORTERM ?? '')
    // Apple Terminal before macOS 26 and many SSH setups only do 256 colours.
    if (!truecolor) args.push('--vo-tct-256=yes')
  }
  return { graphics, args }
}
