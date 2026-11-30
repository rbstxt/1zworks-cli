// @ts-check
import { accessSync, constants, existsSync } from 'node:fs'
import path from 'node:path'

/** @typedef {import('./players.js').Player} Player */
/** @typedef {{ platform: string, env: Record<string, string | undefined>, home: string }} System */
/** @typedef {{ kind: 'exe', path: string } | { kind: 'flatpak', id: string }} Found */

/** @param {string} file @param {string} platform */
function isExecutable(file, platform) {
  try {
    accessSync(file, platform === 'win32' ? constants.F_OK : constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * @param {string} name
 * @param {System} system
 * @returns {string | null}
 */
export function which(name, { platform, env }) {
  const dirs = (env.PATH ?? env.Path ?? '').split(platform === 'win32' ? ';' : ':').filter(Boolean)
  const exts = platform === 'win32' ? ['', ...(env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';')] : ['']
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = path.join(dir, name + ext)
      if (isExecutable(file, platform)) return file
    }
  }
  return null
}

/**
 * @param {Player} player
 * @param {System} system
 * @returns {Found | null}
 */
export function locate(player, system) {
  for (const name of player.commands) {
    const found = which(name, system)
    if (found) return { kind: 'exe', path: found }
  }
  for (const file of player.paths(system.env, system.home)) {
    if (existsSync(file)) return { kind: 'exe', path: file }
  }
  if (player.flatpak && system.platform === 'linux' && which('flatpak', system)) {
    const dirs = ['/var/lib/flatpak/app', path.join(system.home, '.local/share/flatpak/app')]
    if (dirs.some((dir) => existsSync(path.join(dir, player.flatpak ?? '')))) return { kind: 'flatpak', id: player.flatpak }
  }
  return null
}
