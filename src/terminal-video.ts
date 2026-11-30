export const GRAPHICS = ['kitty', 'sixel', 'blocks'] as const
export type Graphics = (typeof GRAPHICS)[number]
export type Env = Record<string, string | undefined>

export function isGraphics(value: string): value is Graphics {
  return GRAPHICS.some((g) => g === value)
}

/**
 * Guesses the best image protocol from the environment. Terminals do not
 * advertise kitty graphics in a variable, so this is a list of known ones;
 * `--graphics` overrides it.
 */
export function detectGraphics(env: Env): Graphics {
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

/** `mpv --vo=help` lists one output per line, name first. */
export function parseVideoOutputs(help: string): Set<string> {
  return new Set(
    help
      .split('\n')
      .map((line) => /^\s+([a-z0-9_-]+)\s/.exec(line)?.[1])
      .filter((name) => name !== undefined),
  )
}

const VIDEO_OUTPUT: Record<Graphics, string> = { kitty: 'kitty', sixel: 'sixel', blocks: 'tct' }

/**
 * mpv options that draw video inside the terminal. Falls back to character
 * blocks when this mpv build lacks the wanted output (Homebrew's has no sixel).
 */
export function terminalMpvArgs(wanted: Graphics, available: Set<string>, env: Env): { graphics: Graphics; args: string[] } {
  const graphics = available.has(VIDEO_OUTPUT[wanted]) ? wanted : 'blocks'
  // The status line and log messages would be drawn over the picture.
  const args = [`--vo=${VIDEO_OUTPUT[graphics]}`, '--really-quiet', '--profile=sw-fast']
  if (graphics === 'kitty' && !env.SSH_CONNECTION && !env.SSH_TTY) args.push('--vo-kitty-use-shm=yes')
  if (graphics === 'blocks') {
    args.push('--vo-tct-algo=half-blocks')
    // Apple Terminal before macOS 26 and many SSH setups only do 256 colours.
    if (!/truecolor|24bit/i.test(env.COLORTERM ?? '')) args.push('--vo-tct-256=yes')
  }
  return { graphics, args }
}
