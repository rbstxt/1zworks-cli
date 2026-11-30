import { accessSync, constants, existsSync } from 'node:fs'
import path from 'node:path'
import type { Env, Player } from './players.ts'

export interface System {
  platform: string
  env: Env
  home: string
}

export type Found = { kind: 'exe'; path: string } | { kind: 'flatpak'; id: string }

function isExecutable(file: string, platform: string): boolean {
  try {
    accessSync(file, platform === 'win32' ? constants.F_OK : constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function which(name: string, { platform, env }: System): string | null {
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

export function locate(player: Player, system: System): Found | null {
  for (const name of player.commands) {
    const found = which(name, system)
    if (found) return { kind: 'exe', path: found }
  }
  for (const file of player.paths(system.env, system.home)) {
    if (existsSync(file)) return { kind: 'exe', path: file }
  }
  const appId = player.flatpak
  if (appId && system.platform === 'linux' && which('flatpak', system)) {
    const dirs = ['/var/lib/flatpak/app', path.join(system.home, '.local/share/flatpak/app')]
    if (dirs.some((dir) => existsSync(path.join(dir, appId)))) return { kind: 'flatpak', id: appId }
  }
  return null
}
