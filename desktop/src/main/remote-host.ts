// WebRTC host for live view and control (src/lib/remote-session).
// Electron is imported lazily: the headless cloud builder loads the poller
// under plain Node and must not pull Electron in.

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
      requesterName?: string | null
      machineName?: string | null
      viewerMachineId?: string | null
      viewerPlace?: string | null
      viewerBrowser?: string | null
      sameAccount?: boolean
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
      if (signal.type === 'answer') console.info('[remote]', sessionId, 'answer received')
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
  return join(__dirname, `../preload/${name}.js`)
}

export function sessionBannerHtml(line: string, detail: string, controlling: boolean): string {
  return `<!doctype html><html><body style="margin:0;font:14px sans-serif;background:#1a1a1a;color:#fff;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;height:100vh;box-sizing:border-box;${controlling ? 'outline:3px solid #f4f4f4' : ''}">
    <span><strong>${line}</strong><br>${detail}</span>
    <button id="stop" style="min-height:44px;padding:0 16px">Stop</button>
    <script>document.getElementById('stop').onclick=()=>{ window.lokiBanner.stop() }</script>
  </body></html>`
}

async function showSessionBanner(
  stop: () => void,
  input: { requester: string; controlling: boolean; away: boolean },
) {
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
  const controlling = input.controlling
  const line = input.away
    ? `${input.requester} is viewing this computer while you’re away`
    : controlling
      ? `${input.requester} is controlling this computer`
      : `${input.requester} is viewing this computer`
  const detail = input.away
    ? 'View only · allowed because viewing while away is on'
    : controlling
      ? 'Keyboard and mouse'
      : 'View only'
  const html = sessionBannerHtml(line, detail, controlling)
  ipcMain.removeAllListeners('remote-banner-stop')
  ipcMain.on('remote-banner-stop', () => stop())
  await banner.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  stopBanner = () => {
    ipcMain.removeAllListeners('remote-banner-stop')
    if (!banner.isDestroyed()) banner.close()
  }
}

async function screenLocked(): Promise<boolean> {
  try {
    const { execFileSync } = await import('node:child_process')
    const out = execFileSync(
      'dbus-send',
      [
        '--session',
        '--print-reply',
        '--dest=org.freedesktop.ScreenSaver',
        '/org/freedesktop/ScreenSaver',
        'org.freedesktop.ScreenSaver.GetActive',
      ],
      { encoding: 'utf8', timeout: 2000 },
    )
    return /boolean true/.test(out)
  } catch {
    return false
  }
}

async function machineLabel(): Promise<string> {
  const { hostname } = await import('node:os')
  return hostname()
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
  const label = live.session.machineName || (await machineLabel())
  const ask = {
    machineName: label,
    sameAccount: live.session.sameAccount !== false,
    requesterName: live.session.requesterName,
    viewerPlace: live.session.viewerPlace,
    viewerBrowser: live.session.viewerBrowser,
  }
  const { bannerLine } = await import('@/lib/remote-consent-copy')
  const requester = bannerLine({ ...ask, permission: 'view' }, false).replace(/ is viewing this computer$/, '')
  if (!sessionShow) {
    await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'waiting-host' })
    const { askConsent } = await import('./remote-consent')
    const answer = await askConsent({
      ...ask,
      permission: 'view',
    })
    if (answer === 'timed-out') {
      await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'timed-out' })
      return { ok: false, error: 'timed-out' }
    }
    sessionShow = answer === 'allow'
  }
  console.info('[remote]', sessionId, sessionShow ? 'view allowed' : 'view declined')
  if (!sessionShow) {
    await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'declined' })
    return { ok: false, error: 'declined' }
  }
  // Stop any earlier session before the portal opens. Stopping afterwards
  // would kill the portal session this start just created.
  stopRemoteHost()
  let sessionControl = false
  if (permission === 'control') {
    if (awayControl) sessionControl = await prepareRemoteControl()
    else {
      await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'waiting-host' })
      const { askConsent } = await import('./remote-consent')
      const answer = await askConsent({
        ...ask,
        permission: 'control',
      })
      if (answer === 'timed-out') {
        await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'timed-out' })
        return { ok: false, error: 'timed-out' }
      }
      sessionControl = answer === 'allow' && (await prepareRemoteControl())
    }
    if (!sessionControl) permission = 'view'
  }
  const abandon = async (error: string) => {
    if (!host) await releaseRemoteInput()
    return { ok: false, error }
  }
  const again = await readSession(base, token, sessionId)
  if (!again?.session || again.session.stopped || again.session.machineId !== machineId()) {
    return abandon('That session is gone.')
  }
  if (again.session.permission !== live.session.permission) {
    return abandon('That session changed while this computer was asking.')
  }
  let electron: typeof import('electron')
  try {
    electron = await loadElectron()
  } catch {
    return abandon('This builder has no screen.')
  }
  const { app, BrowserWindow, session, desktopCapturer, screen } = electron
  captureSession = session.fromPartition('loki-remote-host')
  captureSession.setDisplayMediaRequestHandler(async (request, callback) => {
    const frameUrl = request.frame?.url ?? ''
    if (!frameUrl.includes('remote-host.html') && !frameUrl.startsWith('file:')) {
      callback({})
      return
    }
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'] })
      const screenSource = sources[0]
      if (!screenSource) {
        callback({})
        void postSignal(base, token, sessionId, { type: 'need-consent', reason: 'cannot-capture' })
        return
      }
      callback({ video: screenSource })
    } catch {
      callback({})
      void postSignal(base, token, sessionId, { type: 'need-consent', reason: 'cannot-capture' })
    }
  })
  await postSignal(base, token, sessionId, { type: 'allowed', permission })
  const wayland = Boolean(process.env.WAYLAND_DISPLAY)
  let streamSize = screen.getPrimaryDisplay().size
  if (await screenLocked()) {
    await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'locked' })
    return abandon('locked')
  }
  if (wayland) {
    const input = await import('./remote-input')
    const opened = sessionControl ? await input.prepareRemoteControl() : await input.prepareRemoteView()
    if (opened) {
      const { rememberPortalGrant } = await import('./remote-grant')
      rememberPortalGrant(sessionControl ? 'control' : 'view')
    }
    const portal = input.portalStreamSize()
    if (!opened || !portal || portal.width <= 0 || portal.height <= 0) {
      const status = input.portalLastStatus()
      const reason = status === 'timed-out' ? 'timed-out' : status === 'declined' ? 'declined' : 'cannot-capture'
      await postSignal(base, token, sessionId, { type: 'need-consent', reason })
      return abandon(reason)
    }
    // View consent may have waited in the OS dialog for two minutes.
    // Re-check ownership and cancellation before any frame can be sent.
    const current = await readSession(base, token, sessionId)
    if (!current?.session || current.session.stopped || current.session.machineId !== machineId()
      || current.session.permission !== live.session.permission) return abandon('That session ended.')
    if (await screenLocked()) {
      await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'locked' })
      return abandon('locked')
    }
    console.info('[remote]', sessionId, 'portal opened')
    streamSize = { width: portal.width, height: portal.height }
  }
  const win = new BrowserWindow({
    show: false,
    width: 320,
    height: 200,
    webPreferences: {
      backgroundThrottling: false,
      preload: preloadFile('remote'),
      sandbox: false,
      contextIsolation: true,
      session: captureSession,
    },
  })
  const file = resourceFile('remote-host.html', app.isPackaged)
  const ice = JSON.stringify(live.iceServers ?? [])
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
  const onLock = () => {
    if (host?.events === ac) void stopRemoteHostAndTell()
  }
  electron.powerMonitor?.on('lock-screen', onLock)
  electron.powerMonitor?.on('suspend', onLock)
  ac.signal.addEventListener('abort', () => {
    electron.powerMonitor?.removeListener('lock-screen', onLock)
    electron.powerMonitor?.removeListener('suspend', onLock)
  }, { once: true })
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
    if (parsed.signal.type !== 'ice') console.info('[remote]', sessionId, parsed.signal.type)
    void postSignal(base, token, sessionId, parsed.signal)
  }
  const onInput = (_e: unknown, raw: unknown) => {
    if (host?.permission !== 'control' || !host.sessionControl) return
    if (live.session?.viewerMachineId && live.session.viewerMachineId === machineId()) return
    const parsed = parseRemoteInput(raw)
    if (parsed.ok) void applyRemoteInput(parsed.input).catch(() => {})
  }
  const onFailed = () => {
    console.warn('[remote]', sessionId, 'capture failed')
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
  const fromHost = <T extends unknown[]>(fn: (...args: T) => void) =>
    (event: import('electron').IpcMainEvent, ...args: T) => {
      if (!ac.signal.aborted && !win.isDestroyed() && event.sender === win.webContents) fn(...args)
    }
  ipcMain.removeAllListeners('remote-host-stage')
  ipcMain.on('remote-host-stage', fromHost((name: unknown) => {
    if (typeof name === 'string' && /^(first-encoded-frame|ice-(new|checking|connected|completed|disconnected|failed|closed))$/.test(name))
      console.info('[remote]', sessionId, name)
  }))
  ipcMain.on('remote-host-signal', fromHost((signal: unknown) => onSignal(null, signal)))
  ipcMain.on('remote-host-input', fromHost((raw: unknown) => onInput(null, raw)))
  ipcMain.on('remote-host-failed', fromHost(onFailed))
  ipcMain.on('remote-host-stop', fromHost(onStop))

  try {
    await win.loadFile(file, {
      query: {
        session: sessionId,
        permission,
        ice,
        screenWidth: String(streamSize.width),
        screenHeight: String(streamSize.height),
        portal: wayland ? '1' : '0',
      },
    })
  } catch {
    onFailed()
    return { ok: false, error: 'cannot-capture' }
  }
  if (ac.signal.aborted) return { ok: false, error: 'ended' }
  if (wayland) {
    const input = await import('./remote-input')
    let first = true
    const unsubscribe = input.onPortalFrame((jpeg) => {
      if (first) console.info('[remote]', sessionId, 'first captured frame')
      first = false
      if (!win.isDestroyed()) win.webContents.send('remote-host-frame', jpeg)
    }, onFailed)
    ac.signal.addEventListener('abort', unsubscribe, { once: true })
  }
  void listen(base, token, sessionId, win, ac)
  // Prove a screen can be captured before saying the start succeeded.
  // Wayland already opened one portal session; a second getSources would ask again.
  try {
    if (wayland) {
      await showSessionBanner(onStop, {
        requester,
        controlling: sessionControl,
        away: awayView && !sessionControl,
      })
      notify()
      return { ok: true }
    }
    const sources = await desktopCapturer.getSources({ types: ['screen'] })
    if (!sources[0]) {
      await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'cannot-capture' })
      stopRemoteHost(sessionId)
      return { ok: false, error: 'cannot-capture' }
    }
  } catch {
    await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'cannot-capture' })
    stopRemoteHost(sessionId)
    return { ok: false, error: 'cannot-capture' }
  }
  await showSessionBanner(onStop, {
    requester,
    controlling: sessionControl,
    away: awayView && !sessionControl,
  })
  notify()
  return { ok: true }
}

export function stopRemoteHost(sessionId?: string): void {
  if (sessionId && host && host.sessionId !== sessionId) return
  if (host) {
    host.events.abort()
    clearInterval(host.beat)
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
  stopRemoteHost(current.sessionId)
  await endOnServer(current.base, current.token, current.sessionId)
}
