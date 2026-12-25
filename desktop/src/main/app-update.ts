/**
 * Loki Desktop's own updates: found and downloaded by themselves, installed
 * when somebody says so, in the app (the banner) or in Loki on any device
 * (Compute → this computer → Update). Never while a session works, unless
 * that person says to go on.
 */
import { app, BrowserWindow, Notification } from 'electron'
import { autoUpdater } from 'electron-updater'
import { spawn } from 'child_process'
import { howItUpdates, type InstallFormat } from '@/lib/machines/app-update'
import { LANE_LIVE_QUIET_MS } from '@/lib/agent-execution/lane-admission'
import { setAppUpdater, type UpdateStep } from './app-update-hook'
import { listPtyTabs, ptyLastOutputAt } from './pty-runtime'

type UpdateState = {
  phase?: 'available' | 'downloaded'
  newVersion?: string
  currentVersion?: string
  downloadedFile?: string | null
  installFormat?: InstallFormat
  /** This version installs it itself; an older one showed a command. */
  canInstall?: boolean
  error?: string
}

/** How often an app that stays open looks for a newer version. */
const UPDATE_CHECK_MS = 4 * 60 * 60_000
/** The answer reaches Loki before the app that sends it ends. */
const ANSWER_FIRST_MS = 2_000

let latest: UpdateState | null = null
let icon: string | null = null
export const updateState = (): UpdateState | null => latest

/** From the running program's path. The .deb lives under /opt; an AppImage
 *  says so itself; mac is always the .dmg or .zip, Windows the installer. */
export function detectInstallFormat(): InstallFormat {
  if (process.platform === 'darwin') return 'dmg'
  if (process.platform === 'win32') return 'exe'
  if (process.platform !== 'linux') return 'unknown'
  if (process.env.APPIMAGE) return 'appimage'
  const deb = ['/opt/Loki Desktop', '/opt/Fleet Runner', '/usr/lib/loki-desktop', '/usr/lib/fleet-runner']
  return deb.some((at) => process.execPath.startsWith(at)) ? 'deb' : 'unknown'
}

function say(state: UpdateState): void {
  latest = state
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) continue
    try { w.webContents.send('update-state', latest) } catch { /* the window is going */ }
  }
}

/** Install what is downloaded and open again. False: nothing was installed. */
export async function installUpdate(): Promise<boolean> {
  if (latest?.phase !== 'downloaded') return false
  const how = howItUpdates(detectInstallFormat())
  if (!how.itself) return false
  if (!how.password) {
    // Quietly, and open again afterwards. The updater quits the app.
    autoUpdater.quitAndInstall(true, true)
    return true
  }
  const file = latest.downloadedFile
  if (!file?.endsWith('.deb')) return false
  // The system's own password window. The updater would wait for it with the
  // whole app standing still, so Loki would call this computer off.
  const code = await new Promise<number>((resolve) => {
    const child = spawn('pkexec', ['dpkg', '-i', file], { stdio: 'ignore' })
    child.on('error', () => resolve(-1))
    child.on('exit', (exit) => resolve(exit ?? -1))
  })
  if (code !== 0) {
    say({ ...latest, error: code === 126 || code === 127 ? 'The password was not given, so nothing was installed.' : 'It could not be installed.' })
    return false
  }
  autoUpdater.autoInstallOnAppQuit = false // it is in already
  app.relaunch({ execPath: process.execPath.replace(/-bin$/, '') })
  app.quit()
  return true
}

/** Terminals of ours where something is happening: they end with the app and are opened again after it. */
const working = (): number =>
  listPtyTabs().filter((tab) => Date.now() - (ptyLastOutputAt(tab) ?? 0) < LANE_LIVE_QUIET_MS).length

/** Asked from Loki. The answer first; then, if there is one, the installing. */
async function updateNow(anyway: boolean): Promise<UpdateStep> {
  const how = howItUpdates(detectInstallFormat())
  if (!how.itself) return { answer: { state: 'by-hand', why: how.why } }
  if (latest?.phase !== 'downloaded') {
    const found = await autoUpdater.checkForUpdates()
    if (!found?.isUpdateAvailable) return { answer: { state: 'current' } }
    await found.downloadPromise
  }
  const version = latest?.newVersion
  if (latest?.phase !== 'downloaded' || !version) throw new Error('The new version did not finish downloading. Try again.')
  const busy = anyway ? 0 : working()
  if (busy > 0) return { answer: { state: 'busy', working: busy } }
  return {
    answer: { state: how.password ? 'password' : 'installing', version },
    install: () => setTimeout(() => void installUpdate(), ANSWER_FIRST_MS),
  }
}

/** Look now, and again while the app stays open. */
export function startUpdates(input: { feed: string; icon: string | null }): void {
  icon = input.icon
  setAppUpdater(updateNow)
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  // Loki serves its own releases (src/lib/desktop-releases): GitHub hid the
  // organisation from anyone not signed in, and every check answered 404.
  autoUpdater.setFeedURL({ provider: 'generic', url: input.feed })
  autoUpdater.on('error', (err) => {
    console.warn('[desktop] auto-update error:', err?.message ?? err)
    say({ ...(latest ?? {}), error: err?.message ?? String(err) })
  })
  autoUpdater.on('update-available', (info) => {
    console.log(`[desktop] auto-update: ${info.version} available (current ${app.getVersion()})`)
    say({ phase: 'available', newVersion: info.version, currentVersion: app.getVersion() })
  })
  autoUpdater.on('update-downloaded', (info) => {
    console.log(`[desktop] auto-update: ${info.version} downloaded`)
    const installFormat = detectInstallFormat()
    say({
      phase: 'downloaded',
      newVersion: info.version,
      currentVersion: app.getVersion(),
      downloadedFile: (info as { downloadedFile?: string }).downloadedFile ?? null,
      installFormat,
      canInstall: howItUpdates(installFormat).itself,
    })
    if (Notification.isSupported()) {
      new Notification({
        title: `Loki Desktop ${info.version} is ready`,
        body: 'Open Loki Desktop and press Update.',
        silent: true,
        ...(icon ? { icon } : {}),
      }).show()
    }
  })
  const look = () => {
    if (latest?.phase !== 'downloaded') void autoUpdater.checkForUpdates().catch(() => undefined)
  }
  look()
  // A computer that is never restarted stood five versions behind (24 Dec 2026).
  setInterval(look, UPDATE_CHECK_MS).unref()
}
