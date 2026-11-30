// @ts-check

/** @typedef {'darwin' | 'win32' | 'linux'} Platform */
/** @typedef {Record<string, string | undefined>} Env */

/**
 * @typedef {object} Launch
 * @property {string} command
 * @property {string[]} args
 * @property {boolean} attached Wait for the player and share the terminal. GUI players are detached so the shell returns.
 */

/**
 * @typedef {object} Player
 * @property {string} id
 * @property {string} label
 * @property {Platform[]} platforms
 * @property {string[]} commands names looked up on PATH
 * @property {(env: Env, home: string) => string[]} paths known install locations outside PATH
 * @property {string} [flatpak] Flatpak app id (Linux)
 * @property {boolean} [acceptsArgs] false when arguments after `--` cannot be passed on
 * @property {(exe: string, stream: Stream, extra: string[]) => Launch} launch
 */

/** @typedef {{ url: string, title: string }} Stream */

/** @param {Env} env @param {string} rest */
const programFiles = (env, rest) =>
  [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432]
    .filter((dir) => dir !== undefined)
    .map((dir) => `${dir}\\${rest}`)

/** @param {string} app @param {string} home */
const macApp = (app, home) => [`/Applications/${app}`, `${home}/Applications/${app}`]

const none = () => []

/** @param {string} exe @param {string[]} args @returns {Launch} */
const gui = (exe, args) => ({ command: exe, args, attached: false })

/**
 * Every player gets the variant URL chosen by the CLI, so quality does not
 * depend on each player's own adaptive logic.
 * @type {Player[]}
 */
export const PLAYERS = [
  {
    id: 'mpv',
    label: 'mpv',
    platforms: ['darwin', 'win32', 'linux'],
    commands: ['mpv'],
    paths: (env, home) => [...macApp('mpv.app/Contents/MacOS/mpv', home), ...programFiles(env, 'mpv\\mpv.exe')],
    flatpak: 'io.mpv.Mpv',
    launch: (exe, s, extra) => ({
      command: exe,
      args: ['--hls-bitrate=max', `--force-media-title=${s.title}`, ...extra, '--', s.url],
      attached: true,
    }),
  },
  {
    id: 'iina',
    label: 'IINA',
    platforms: ['darwin'],
    commands: ['iina-cli', 'iina'],
    paths: (_env, home) => macApp('IINA.app/Contents/MacOS/iina-cli', home),
    // iina-cli reads stdin as a playlist when it is not a TTY.
    launch: (exe, s, extra) => gui(exe, ['--no-stdin', s.url, `--mpv-force-media-title=${s.title}`, ...extra]),
  },
  {
    id: 'vlc',
    label: 'VLC',
    platforms: ['darwin', 'win32', 'linux'],
    commands: ['vlc'],
    paths: (env, home) => [...macApp('VLC.app/Contents/MacOS/VLC', home), ...programFiles(env, 'VideoLAN\\VLC\\vlc.exe')],
    flatpak: 'org.videolan.VLC',
    launch: (exe, s, extra) => gui(exe, [`--meta-title=${s.title}`, ...extra, s.url]),
  },
  {
    id: 'quicktime',
    label: 'QuickTime Player',
    platforms: ['darwin'],
    commands: [],
    paths: () => ['/System/Applications/QuickTime Player.app', '/Applications/QuickTime Player.app'],
    acceptsArgs: false,
    // The URL goes in argv, not into the script text.
    launch: (_exe, s) =>
      gui('osascript', [
        '-e',
        'on run argv',
        '-e',
        'tell application "QuickTime Player"',
        '-e',
        'activate',
        '-e',
        'open URL (item 1 of argv)',
        '-e',
        'end tell',
        '-e',
        'end run',
        s.url,
      ]),
  },
  {
    id: 'mpvnet',
    label: 'mpv.net',
    platforms: ['win32'],
    commands: ['mpvnet'],
    paths: (env) => [
      ...programFiles(env, 'mpv.net\\mpvnet.exe'),
      ...(env.LOCALAPPDATA ? [`${env.LOCALAPPDATA}\\Programs\\mpv.net\\mpvnet.exe`] : []),
    ],
    launch: (exe, s, extra) => gui(exe, ['--hls-bitrate=max', `--force-media-title=${s.title}`, ...extra, s.url]),
  },
  {
    id: 'mpc-hc',
    label: 'MPC-HC',
    platforms: ['win32'],
    commands: ['mpc-hc64', 'mpc-hc'],
    paths: (env) => [
      ...programFiles(env, 'MPC-HC\\mpc-hc64.exe'),
      ...programFiles(env, 'MPC-HC\\mpc-hc.exe'),
      ...programFiles(env, 'K-Lite Codec Pack\\MPC-HC64\\mpc-hc64.exe'),
    ],
    launch: (exe, s, extra) => gui(exe, [s.url, ...extra]),
  },
  {
    id: 'mpc-be',
    label: 'MPC-BE',
    platforms: ['win32'],
    commands: ['mpc-be64', 'mpc-be'],
    paths: (env) => [...programFiles(env, 'MPC-BE x64\\mpc-be64.exe'), ...programFiles(env, 'MPC-BE\\mpc-be.exe')],
    launch: (exe, s, extra) => gui(exe, [s.url, ...extra]),
  },
  {
    id: 'potplayer',
    label: 'PotPlayer',
    platforms: ['win32'],
    commands: ['PotPlayerMini64', 'PotPlayerMini'],
    paths: (env) => [
      ...programFiles(env, 'DAUM\\PotPlayer\\PotPlayerMini64.exe'),
      ...programFiles(env, 'PotPlayer\\PotPlayerMini64.exe'),
      ...programFiles(env, 'DAUM\\PotPlayer\\PotPlayerMini.exe'),
    ],
    launch: (exe, s, extra) => gui(exe, [s.url, ...extra]),
  },
  {
    id: 'celluloid',
    label: 'Celluloid',
    platforms: ['linux'],
    commands: ['celluloid'],
    paths: none,
    flatpak: 'io.github.celluloid_player.Celluloid',
    launch: (exe, s, extra) => gui(exe, [`--mpv-force-media-title=${s.title}`, ...extra, s.url]),
  },
  {
    id: 'haruna',
    label: 'Haruna',
    platforms: ['linux'],
    commands: ['haruna'],
    paths: none,
    flatpak: 'org.kde.haruna',
    launch: (exe, s, extra) => gui(exe, [...extra, s.url]),
  },
  {
    id: 'smplayer',
    label: 'SMPlayer',
    platforms: ['win32', 'linux'],
    commands: ['smplayer'],
    paths: (env) => programFiles(env, 'SMPlayer\\smplayer.exe'),
    flatpak: 'info.smplayer.SMPlayer',
    launch: (exe, s, extra) => gui(exe, [...extra, s.url]),
  },
  {
    id: 'totem',
    label: 'GNOME Videos (Totem)',
    platforms: ['linux'],
    commands: ['totem'],
    paths: none,
    flatpak: 'org.gnome.Totem',
    launch: (exe, s, extra) => gui(exe, [...extra, s.url]),
  },
  {
    id: 'dragon',
    label: 'Dragon Player',
    platforms: ['linux'],
    commands: ['dragon'],
    paths: none,
    flatpak: 'org.kde.dragonplayer',
    launch: (exe, s, extra) => gui(exe, [...extra, s.url]),
  },
  {
    id: 'ffplay',
    label: 'ffplay (FFmpeg)',
    platforms: ['darwin', 'win32', 'linux'],
    commands: ['ffplay'],
    paths: none,
    launch: (exe, s, extra) => ({
      command: exe,
      args: ['-hide_banner', '-loglevel', 'error', '-autoexit', '-window_title', s.title, ...extra, s.url],
      attached: true,
    }),
  },
]

/** @param {string} platform */
export function playersFor(platform) {
  return PLAYERS.filter((p) => p.platforms.some((x) => x === platform))
}

/**
 * Wraps a launch so it goes through `flatpak run`.
 * @param {string} appId
 * @param {Launch} launch
 * @returns {Launch}
 */
export function viaFlatpak(appId, launch) {
  return { ...launch, command: 'flatpak', args: ['run', appId, ...launch.args] }
}

/**
 * `auto` picks the first installed player in table order (mpv first, ffplay
 * last); otherwise the named player must be installed.
 * @template F
 * @param {string} requested player id or `auto`
 * @param {Player[]} candidates players for this platform
 * @param {(player: Player) => F | null} find
 * @returns {{ player: Player, found: F }}
 */
export function choosePlayer(requested, candidates, find) {
  if (requested === 'auto') {
    for (const player of candidates) {
      const found = find(player)
      if (found !== null) return { player, found }
    }
    throw new Error(`no video player found; install one of: ${candidates.map((p) => p.label).join(', ')}`)
  }
  const player = candidates.find((p) => p.id === requested)
  if (!player) {
    throw new Error(`unknown player \`${requested}\` on this platform; choose from: ${candidates.map((p) => p.id).join(', ')}, terminal`)
  }
  const found = find(player)
  if (found === null) throw new Error(`${player.label} is not installed; run \`1zworks players\` to see what is`)
  return { player, found }
}
