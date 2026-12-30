/**
 * Loki Desktop opens by itself when this computer starts, and waits in the
 * tray. Set when its person adds the computer (the page that asks says so)
 * and switched in the tray menu; an app that was here before is left as it is.
 */
import { app } from 'electron'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { autostartEntry } from './autostart-entry'

const FILE = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart', 'loki-desktop.desktop')
const ARGS = ['--background']

/** What starts it: the AppImage, the Nix profile binary, or the launcher beside the program. */
const program = () =>
  process.env.APPIMAGE ||
  process.env.LOKI_DESKTOP_BIN ||
  process.execPath.replace(/-bin$/, '')

/** False where something else starts it (a system service, a development run). */
export function canStartAtLogin(): boolean {
  if (!app.isPackaged && !process.env.LOKI_DESKTOP_BIN) return false
  if (process.platform !== 'linux') return true
  const bin = program()
  return (
    Boolean(process.env.APPIMAGE) ||
    Boolean(process.env.LOKI_DESKTOP_BIN) ||
    bin.startsWith('/opt/') ||
    bin.includes('/nix/store/') ||
    bin.includes('/.nix-profile/')
  )
}

export function startsAtLogin(): boolean {
  if (process.platform === 'linux') return existsSync(FILE)
  return app.getLoginItemSettings({ args: ARGS }).openAtLogin
}

export function setStartAtLogin(on: boolean): void {
  if (!canStartAtLogin()) return
  try {
    if (process.platform !== 'linux') return app.setLoginItemSettings({ openAtLogin: on, args: ARGS })
    if (!on) return rmSync(FILE, { force: true })
    mkdirSync(dirname(FILE), { recursive: true })
    writeFileSync(FILE, autostartEntry(program(), ARGS))
  } catch (e) {
    console.warn('[desktop] start at login not changed:', (e as Error).message)
  }
}
