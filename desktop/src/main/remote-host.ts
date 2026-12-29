// WebRTC host for live view and control (src/lib/remote-session).
// Electron is imported lazily: the headless cloud builder loads the poller
// under plain Node and must not pull Electron in.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  parseRemoteInput,
  parseRemoteSignal,
  REMOTE_START_MAX_AGE_MS,
  type RemotePermission,
} from '@/lib/remote-session'
import { APP_URL } from '@/config/brand'
import { machineHeaders, machineId } from './machine-id'
import {
  applyRemoteInput,
  dropRemoteInput,
  prepareRemoteControl,
  releaseRemoteInput,
} from './remote-input'
import { listenHostSignals, postHostBeat, watchHostDeadline } from './remote-host-link'

type Host = {
  sessionId: string
  permission: RemotePermission
  /** Control granted for this session only. Never written to disk. */
  sessionControl: boolean
  base: string
  token: string
  window: import('electron').BrowserWindow
  events: AbortController
  beat: ReturnType<typeof setInterval>
  watch: ReturnType<typeof setInterval>
  deadline: { stop: () => void }
  startedAt: number
  lastBeatOk: number
}

let host: Host | null = null
let stopBanner: (() => void) | null = null
let captureSession: import('electron').Session | null = null

/** Tests replace Electron with a stand-in. Production always imports the real one. */
let electronForTests: typeof import('electron') | null = null
export function setRemoteHostElectronForTests(electron: typeof import('electron') | null): void {
  electronForTests = electron
}

async function loadElectron(): Promise<typeof import('electron')> {
  if (electronForTests) return electronForTests
  return import('electron')
}

export function remoteHostActive(): boolean {
  return host !== null
}

export function onRemoteHostChange(cb: () => void): void {
  listeners.add(cb)
}
const listeners = new Set<() => void>()
function notify() {
  for (const cb of listeners) cb()
}

function hostHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...machineHeaders(),
  }
}

async function postSignal(base: string, token: string, sessionId: string, signal: unknown) {
  await fetch(`${base}/api/remote/sessions/${sessionId}/signal`, {
    method: 'POST',
    headers: hostHeaders(token),
    body: JSON.stringify({ role: 'host', signal }),
  }).catch(() => {})
}

async function readSession(base: string, token: string, sessionId: string) {
  const res = await fetch(`${base}/api/remote/sessions/${sessionId}`, {
    headers: hostHeaders(token),
  }).catch(() => null)
  if (!res?.ok) return null
  return (await res.json().catch(() => null)) as {
    session?: {
      machineId: string
      permission: RemotePermission
      stopped: boolean
      createdAt: number
      allowViewAway?: boolean
      allowControlAway?: boolean
    }
    iceServers?: unknown
  } | null
}

async function listen(
  base: string,
  token: string,
  sessionId: string,
  win: import('electron').BrowserWindow,
  ac: AbortController,
) {
  await listenHostSignals({
    base,
    headers: hostHeaders(token),
    sessionId,
    signal: ac.signal,
    onSignal: (signal) => {
      if (!win.isDestroyed()) win.webContents.send('remote-viewer-signal', signal)
    },
    onEnded: () => stopRemoteHost(sessionId),
  })
}

function resourceFile(name: string, packaged: boolean): string {
  if (!packaged) return join(__dirname, '..', '..', 'resources', name)
  return join(process.resourcesPath, name)
}

function preloadFile(name: string): string {
  const mjs = join(__dirname, `../preload/${name}.mjs`)
  return existsSync(mjs) ? mjs : join(__dirname, `../preload/${name}.js`)
}

async function showSessionBanner(stop: () => void) {
  const { BrowserWindow, ipcMain } = await loadElectron()
  const banner = new BrowserWindow({
    width: 360,
    height: 88,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    webPreferences: {
      preload: preloadFile('remote-banner'),
      sandbox: true,
      contextIsolation: true,
    },
  })
  const html = `<!doctype html><html><body style="margin:0;font:14px sans-serif;background:#1a1a1a;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:12px 16px;height:100vh;box-sizing:border-box">
    <span>Someone is using this computer from Loki.</span>
    <button id="stop" style="min-height:44px;padding:0 16px">Stop</button>
    <script>document.getElementById('stop').onclick=()=>{ window.lokiBanner.stop() }</script>
  </body></html>`
  ipcMain.removeAllListeners('remote-banner-stop')
  ipcMain.on('remote-banner-stop', () => stop())
  await banner.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  stopBanner = () => {
    ipcMain.removeAllListeners('remote-banner-stop')
    if (!banner.isDestroyed()) banner.close()
  }
}

/** A dialog left unanswered for two minutes counts as Deny. */
async function askOnThisComputer(input: {
  buttons: [string, string]
  message: string
  detail: string
}): Promise<number> {
  const { dialog } = await loadElectron()
  const asked = dialog.showMessageBox({
    type: 'question',
    buttons: input.buttons,
    defaultId: 0,
    cancelId: 0,
    message: input.message,
    detail: input.detail,
  })
  const timeout = new Promise<{ response: number }>((resolve) => {
    setTimeout(() => resolve({ response: 0 }), 120_000)
  })
  const answer = await Promise.race([asked, timeout])
  return answer.response
}

async function endOnServer(base: string, token: string, sessionId: string) {
  await fetch(`${base}/api/remote/sessions/${sessionId}`, {
    method: 'POST',
    headers: hostHeaders(token),
    body: JSON.stringify({ stop: true }),
  }).catch(() => {})
}

/** The only Loki origin this process may send its token and machine key to. */
export function pinnedLokiOrigin(base: string): string | null {
  const configured = (process.env.LOKI_WEB_URL || APP_URL).replace(/\/$/, '')
  try {
    const asked = new URL(base).origin
    if (asked !== new URL(configured).origin) return null
    return asked
  } catch {
    return null
  }
}

export async function startRemoteHost(
  base: string,
  token: string,
  sessionId: string,
  _permission: RemotePermission,
): Promise<{ ok: boolean; error?: string }> {
  const pinned = pinnedLokiOrigin(base)
  if (!pinned) return { ok: false, error: 'That address is not this computer’s Loki.' }
  base = pinned
  const live = await readSession(base, token, sessionId)
  if (!live?.session || live.session.stopped) {
    return { ok: false, error: 'That session is gone.' }
  }
  if (live.session.machineId !== machineId()) {
    return { ok: false, error: 'That session is for another computer.' }
  }
  if (Date.now() - live.session.createdAt > REMOTE_START_MAX_AGE_MS) {
    return { ok: false, error: 'That session is too old to start.' }
  }
  let permission = live.session.permission
  const awayView = live.session.allowViewAway === true
  const awayControl = live.session.allowControlAway === true
  // Asked every session, unless this machine already allowed viewing while away.
  // A file under ~/.loki cannot answer for the person.
  let sessionShow = awayView
  if (!sessionShow) {
    const answer = await askOnThisComputer({
      buttons: ['Not now', 'Share this screen'],
      message: 'Show this screen in Loki?',
      detail:
        'Someone signed in as you asked to see this computer. Nothing is shared until you say yes. This lasts only for this session, and it does not allow the keyboard or mouse.',
    })
    sessionShow = answer === 1
  }
  if (!sessionShow) {
    await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'not-shared' })
    return { ok: false, error: 'Show this screen in Loki is off.' }
  }
  // Stop any earlier session before the portal opens. Stopping afterwards
  // would kill the portal session this start just created.
  stopRemoteHost()
  let sessionControl = false
  if (permission === 'control') {
    if (awayControl) sessionControl = await prepareRemoteControl()
    else {
      const answer = await askOnThisComputer({
        buttons: ['Watch only', 'Allow control for this session'],
        message: 'Let Loki use this keyboard and mouse?',
        detail: 'This lasts only for this session. Watching does not need it.',
      })
      sessionControl = answer === 1 && (await prepareRemoteControl())
    }
    if (!sessionControl) permission = 'view'
  }
  const again = await readSession(base, token, sessionId)
  if (!again?.session || again.session.stopped || again.session.machineId !== machineId()) {
    return { ok: false, error: 'That session is gone.' }
  }
  if (again.session.permission !== live.session.permission) {
    return { ok: false, error: 'That session changed while this computer was asking.' }
  }
  let electron: typeof import('electron')
  try {
    electron = await loadElectron()
  } catch {
    return { ok: false, error: 'This builder has no screen.' }
  }
  const { app, BrowserWindow, session, desktopCapturer, screen } = electron
  captureSession = session.fromPartition('loki-remote-host')
  captureSession.setDisplayMediaRequestHandler(async (request, callback) => {
    const frameUrl = request.frame?.url ?? ''
    if (!frameUrl.includes('remote-host.html') && !frameUrl.startsWith('file:')) {
      callback({})
      return
    }
    const sources = await desktopCapturer.getSources({ types: ['screen'] })
    callback({ video: sources[0] })
  })
  const display = screen.getPrimaryDisplay()
  const win = new BrowserWindow({
    show: false,
    width: 320,
    height: 200,
    webPreferences: {
      preload: preloadFile('remote'),
      sandbox: false,
      contextIsolation: true,
      session: captureSession,
    },
  })
  const file = resourceFile('remote-host.html', app.isPackaged)
  const ice = JSON.stringify(live.iceServers ?? [])
  await win.loadFile(file, {
    query: {
      session: sessionId,
      permission,
      ice,
      screenWidth: String(display.size.width),
      screenHeight: String(display.size.height),
    },
  })
  const ac = new AbortController()
  const startedAt = Date.now()
  const sendBeat = async () => {
    const ok = await postHostBeat({ base, headers: hostHeaders(token), sessionId })
    if (!ok) {
      stopRemoteHost(sessionId)
      return
    }
    if (host?.sessionId === sessionId) host.lastBeatOk = Date.now()
  }
  const beat = setInterval(() => {
    void sendBeat()
  }, 15_000)
  const watch = setInterval(() => {
    if (!sessionShow) {
      void endOnServer(base, token, sessionId)
      stopRemoteHost(sessionId)
    }
  }, 1000)
  const deadline = watchHostDeadline({
    startedAt,
    lastBeatOk: () => host?.lastBeatOk ?? startedAt,
    onExpired: () => stopRemoteHost(sessionId),
  })
  host = {
    sessionId,
    permission,
    sessionControl,
    base,
    token,
    window: win,
    events: ac,
    beat,
    watch,
    deadline,
    startedAt,
    lastBeatOk: startedAt,
  }
  void sendBeat()

  const { ipcMain } = electron
  const onSignal = (_e: unknown, signal: unknown) => {
    const parsed = parseRemoteSignal(signal)
    if (!parsed.ok) return
    if (parsed.signal.type === 'host-ready' && permission !== 'control') {
      parsed.signal.control = false
    }
    void postSignal(base, token, sessionId, parsed.signal)
  }
  const onInput = (_e: unknown, raw: unknown) => {
    if (host?.permission !== 'control' || !host.sessionControl) return
    const parsed = parseRemoteInput(raw)
    if (parsed.ok) void applyRemoteInput(parsed.input).catch(() => {})
  }
  const onFailed = () => {
    void postSignal(base, token, sessionId, { type: 'need-consent', reason: 'cannot-capture' })
    stopRemoteHost(sessionId)
  }
  const onStop = () => {
    void endOnServer(base, token, sessionId)
    stopRemoteHost(sessionId)
  }
  ipcMain.removeAllListeners('remote-host-signal')
  ipcMain.removeAllListeners('remote-host-input')
  ipcMain.removeAllListeners('remote-host-failed')
  ipcMain.removeAllListeners('remote-host-stop')
  ipcMain.on('remote-host-signal', onSignal)
  ipcMain.on('remote-host-input', onInput)
  ipcMain.on('remote-host-failed', onFailed)
  ipcMain.on('remote-host-stop', onStop)

  void listen(base, token, sessionId, win, ac)
  await showSessionBanner(onStop)
  notify()
  return { ok: true }
}

export function stopRemoteHost(sessionId?: string): void {
  if (sessionId && host && host.sessionId !== sessionId) return
  if (host) {
    host.events.abort()
    clearInterval(host.beat)
    clearInterval(host.watch)
    host.deadline.stop()
    dropRemoteInput()
    if (!host.window.isDestroyed()) host.window.close()
    host = null
  }
  if (captureSession) {
    captureSession.setDisplayMediaRequestHandler(null)
    captureSession = null
  }
  void releaseRemoteInput()
  stopBanner?.()
  stopBanner = null
  notify()
}

export async function stopRemoteHostAndTell(): Promise<void> {
  const current = host
  if (!current) return
  await endOnServer(current.base, current.token, current.sessionId)
  stopRemoteHost(current.sessionId)
}
