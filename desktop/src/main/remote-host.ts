// WebRTC host for live view and control (src/lib/remote-session).
// Electron is imported lazily: the headless cloud builder loads the poller
// under plain Node and must not pull Electron in.

import { escapeHtml } from './remote-consent'
import { join } from 'node:path'
import {
  parseRemoteInput,
  parseRemoteSignal,
  remoteStartStale,
  type RemotePermission,
} from '@/lib/remote-session'
import { captureDetailFromStatus } from '@/lib/remote-capture'
import { APP_URL } from '@/config/brand'
import { hostFamily, refreshCaptureReadiness } from './capture-probe'
import { machineHeaders, machineId } from './machine-id'
import {
  applyRemoteInput,
  dropRemoteInput,
  prepareRemoteControl,
  releaseRemoteInput,
  releaseHeldInput,
} from './remote-input'
import { listenHostSignals, postHostBeat, watchHostDeadline } from './remote-host-link'
import { createLockMonitor, readLinuxLockState, type LockState } from './remote-lock'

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
let captureSession: import('electron').Session | null = null

/**
 * Starts still on their way to a picture: asking the person here, or waiting
 * in the desktop's own share dialog. Either can take minutes. A Stop for one
 * of them ends it where it is, so a question nobody waits for any more does
 * not stay on the screen.
 */
type Starting = {
  withdrawn: AbortController
  /** From here the capture helper is this start's own, and may be ended with it. */
  ownsCapture: boolean
  /** Where its session is kept, so Loki can be told when the person here stops it. */
  base: string
  token: string
}
const starting = new Map<string, Starting>()

/** No request to Loki from here may hang: each is one small JSON call. */
const HOST_FETCH_MS = 10_000

/** Tests replace Electron with a stand-in. Production always imports the real one. */
let electronForTests: typeof import('electron') | null = null
let readLockForTests: (() => Promise<LockState>) | undefined
export function setRemoteHostElectronForTests(
  electron: typeof import('electron') | null,
  readLock?: () => Promise<LockState>,
): void {
  electronForTests = electron
  readLockForTests = readLock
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
    signal: AbortSignal.timeout(HOST_FETCH_MS),
  }).catch(() => {})
}

async function readSession(base: string, token: string, sessionId: string) {
  const res = await fetch(`${base}/api/remote/sessions/${sessionId}`, {
    headers: hostHeaders(token),
    signal: AbortSignal.timeout(HOST_FETCH_MS),
  }).catch(() => null)
  if (!res?.ok) return null
  return (await res.json().catch(() => null)) as {
    session?: {
      machineId: string
      permission: RemotePermission
      stopped: boolean
      createdAt: number
      /** The request's age on the server's clock. Absent from an older server. */
      ageMs?: number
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
  return `<!doctype html><html><head><style>
    * {box-sizing:border-box}
    body {margin:0;font:14px/1.4 system-ui;background:#202124;color:white;display:flex;align-items:center;gap:10px;padding:12px 16px;height:100vh;-webkit-app-region:drag}
    section {flex:1;min-width:0;overflow-wrap:anywhere}
    strong {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    span {color:#ccc}
    button {-webkit-app-region:no-drag;cursor:pointer;min-height:44px;border:0;border-radius:24px;padding:0 16px;font:inherit}
    #stop {background:#ffb4ae;color:#450400}
  </style></head><body>
    <section><strong>${escapeHtml(line)}</strong><span>${escapeHtml(detail)}</span></section>
    ${controlling ? '<button id="view">View only</button>' : ''}
    <button id="stop">Stop</button>
    <script>
      document.getElementById('stop').onclick=()=>window.lokiBanner.stop()
      const view = document.getElementById('view')
      if (view) view.onclick=async()=>{
        if (await window.lokiBanner.viewOnly()) {
          document.querySelector('strong').textContent='Screen sharing continues'
          document.querySelector('span').textContent='View only · You control this computer'
          view.remove()
        }
      }
    </script>
  </body></html>`
}

async function showSessionBanner(
  stop: () => void,
  revoke: () => boolean,
  input: { requester: string; controlling: boolean; away: boolean },
  signal: AbortSignal,
) {
  const { BrowserWindow, ipcMain } = await loadElectron()
  if (signal.aborted) return
  const banner = new BrowserWindow({
    width: input.controlling ? 540 : 420,
    height: 100,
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
      ? 'You can both click and type'
      : 'View only'
  const html = sessionBannerHtml(line, detail, controlling)
  const onStop = (event: Electron.IpcMainEvent) => {
    if (event.sender === banner.webContents && !signal.aborted) stop()
  }
  if (controlling) ipcMain.handle('remote-banner-view-only', (event) =>
    event.sender === banner.webContents && !signal.aborted && revoke())
  ipcMain.on('remote-banner-stop', onStop)
  banner.on('closed', () => { if (!signal.aborted) stop() })
  banner.webContents.on('render-process-gone', () => { if (!signal.aborted) stop() })
  signal.addEventListener('abort', () => {
    ipcMain.removeListener('remote-banner-stop', onStop)
    if (controlling) ipcMain.removeHandler('remote-banner-view-only')
    if (!banner.isDestroyed()) banner.close()
  }, { once: true })
  await banner.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch((error: unknown) => {
    if (!signal.aborted) throw error
  })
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
    signal: AbortSignal.timeout(HOST_FETCH_MS),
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
  permission: RemotePermission,
): Promise<{ ok: boolean; error?: string }> {
  const start: Starting = { withdrawn: new AbortController(), ownsCapture: false, base, token }
  starting.set(sessionId, start)
  try {
    return await beginRemoteHost(base, token, sessionId, permission, start)
  } finally {
    if (starting.get(sessionId) === start) starting.delete(sessionId)
  }
}

async function beginRemoteHost(
  base: string,
  token: string,
  sessionId: string,
  _permission: RemotePermission,
  start: Starting,
): Promise<{ ok: boolean; error?: string }> {
  const withdrawn = start.withdrawn.signal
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
  // Judged on the server's clock when it says the age: this computer's own
  // may be minutes off, and then refused every request or none.
  const ageMs = typeof live.session.ageMs === 'number'
    ? live.session.ageMs
    : Date.now() - live.session.createdAt
  if (remoteStartStale(ageMs)) {
    return { ok: false, error: 'That session is too old to start.' }
  }
  const linux = process.platform === 'linux'
  const lock = createLockMonitor(
    readLockForTests ?? (linux ? readLinuxLockState : async () => 'unlocked'),
    () => console.warn('[remote] Could not determine whether the screen is locked.'),
  )
  const locked = async () => {
    await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'locked' })
    return { ok: false, error: 'locked' }
  }
  const initialLock = await lock.check()
  if (initialLock === 'locked') return locked()

  let permission = live.session.permission
  let awayView = initialLock === 'unlocked' && live.session.allowViewAway === true
  let awayControl = permission === 'control' && initialLock === 'unlocked' && live.session.allowControlAway === true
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
  const askLocally = async (mode: RemotePermission) => {
    await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'waiting-host' })
    const { askConsent } = await import('./remote-consent')
    return askConsent({ ...ask, permission: mode }, withdrawn)
  }
  const refuse = async (reason: 'decline' | 'timed-out') => {
    const error = reason === 'decline' ? 'declined' : reason
    await postSignal(base, token, sessionId, { type: 'need-consent', reason: error })
    return { ok: false, error }
  }
  // Stopped by the one who asked while the question was open: nobody was
  // refused, and nothing is reported as a refusal.
  const ended = { ok: false, error: 'That session ended.' }
  if (!awayView) {
    const answer = await askLocally('view')
    if (withdrawn.aborted) return ended
    if (answer !== 'allow') return refuse(answer)
  }
  if (permission === 'control' && !awayControl) {
    const answer = await askLocally('control')
    if (withdrawn.aborted) return ended
    if (answer === 'timed-out') return refuse(answer)
    if (answer === 'decline') permission = 'view'
  }
  const abandon = async (error: string) => {
    if (!host) await releaseRemoteInput()
    return { ok: false, error }
  }
  const stillRequested = async () => {
    if (withdrawn.aborted) return false
    const current = await readSession(base, token, sessionId)
    return current?.session && !current.session.stopped && current.session.machineId === machineId()
      && current.session.permission === live.session?.permission
      && (!awayView || current.session.allowViewAway === true)
      && (!awayControl || current.session.allowControlAway === true)
  }
  const checkBeforeCapture = async () => {
    let state = await lock.check()
    if (state === 'unknown' && (awayView || awayControl)) {
      // An away grant became unusable during setup. Obtain approval for it
      // at the computer before any frame or input can pass.
      const needsConsent = (['view', 'control'] as const).filter(
        (mode) => mode === 'view' ? awayView : awayControl,
      )
      for (const mode of needsConsent) {
        const answer = await askLocally(mode)
        if (withdrawn.aborted) return abandon(ended.error)
        if (answer !== 'allow') {
          await abandon(answer)
          return refuse(answer)
        }
      }
      awayView = false
      awayControl = false
      if (!(await stillRequested())) return abandon('That session ended.')
      lock.renewedConsent()
      state = await lock.check()
    }
    if (state === 'locked') {
      await abandon('locked')
      return locked()
    }
    return null
  }
  if (!(await stillRequested())) return abandon('That session ended.')
  const beforeCapture = await checkBeforeCapture()
  if (beforeCapture) return beforeCapture

  // Stop any earlier session before the portal opens. Stopping afterwards
  // would kill the portal session this start just created.
  stopRemoteHost()
  start.ownsCapture = true
  const sessionControl = permission === 'control' && await prepareRemoteControl()
  if (!sessionControl) {
    permission = 'view'
    awayControl = false
  }
  let electron: typeof import('electron')
  try {
    electron = await loadElectron()
  } catch {
    return abandon('This builder has no screen.')
  }
  const { app, BrowserWindow, session, desktopCapturer, screen } = electron
  await postSignal(base, token, sessionId, { type: 'allowed', permission })
  const wayland = Boolean(process.env.WAYLAND_DISPLAY)
  let streamSize = screen.getPrimaryDisplay().size
  if (wayland) {
    const input = await import('./remote-input')
    const opened = sessionControl ? await input.prepareRemoteControl() : await input.prepareRemoteView()
    if (opened) {
      const { rememberPortalGrant } = await import('./remote-grant')
      rememberPortalGrant(sessionControl ? 'control' : 'view')
    }
    const portal = input.portalStreamSize()
    // Stopped while the desktop's own dialog was open: that is not a failure
    // of the capture, and nobody is told it was.
    if (withdrawn.aborted) return abandon(ended.error)
    if (!opened || !portal || portal.width <= 0 || portal.height <= 0) {
      const status = input.portalLastStatus()
      const reason = status === 'timed-out' ? 'timed-out' : status === 'declined' ? 'declined' : 'cannot-capture'
      // Tell the person watching which of the four things went wrong, so
      // the screen can name the next step. Fixed words only.
      const detail = reason === 'cannot-capture' ? captureDetailFromStatus(status) : undefined
      console.warn(
        '[remote]', sessionId, 'no picture:', status || 'the capture helper did not say why',
        input.portalLastMissing().join(','),
      )
      await postSignal(base, token, sessionId, {
        type: 'need-consent',
        reason,
        ...(detail ? { detail, family: hostFamily() } : {}),
      })
      // The card for this computer should say the same before the next try.
      if (status === 'missing-parts') void refreshCaptureReadiness()
      return abandon(reason)
    }
    // View consent may have waited in the OS dialog for two minutes.
    // Re-check ownership and cancellation before any frame can be sent.
    if (!(await stillRequested())) return abandon('That session ended.')
    streamSize = { width: portal.width, height: portal.height }
  }
  // Wayland control may already have waited in the portal before its
  // capabilities were known. Check again immediately before opening the renderer.
  const afterPortal = await checkBeforeCapture()
  if (afterPortal) return afterPortal
  if (wayland) console.info('[remote]', sessionId, 'portal opened')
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
  // From here a Stop finds the session itself. One that came a moment
  // earlier is honoured now.
  starting.delete(sessionId)
  if (withdrawn.aborted) {
    stopRemoteHost(sessionId)
    return ended
  }
  if (linux) lock.watch(awayView || awayControl, ac.signal, () => {
    console.info('[remote]', sessionId, 'lock protection ended sharing')
    onLock()
  })
  void sendBeat()

  const { ipcMain } = electron
  const onSignal = (_e: unknown, signal: unknown) => {
    const parsed = parseRemoteSignal(signal)
    if (!parsed.ok) return
    if (parsed.signal.type === 'host-ready' && (!host?.sessionControl || host.events !== ac)) {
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
    if (ac.signal.aborted) return { ok: false, error: 'ended' }
    onFailed()
    return { ok: false, error: 'cannot-capture' }
  }
  if (ac.signal.aborted) return { ok: false, error: 'ended' }
  if (wayland) {
    const input = await import('./remote-input')
    if (ac.signal.aborted) return { ok: false, error: 'ended' }
    let first = true
    const unsubscribe = input.onPortalFrame((jpeg) => {
      if (first) console.info('[remote]', sessionId, 'first captured frame')
      first = false
      if (!win.isDestroyed()) win.webContents.send('remote-host-frame', jpeg)
    }, onFailed)
    ac.signal.addEventListener('abort', unsubscribe, { once: true })
  }
  void listen(base, token, sessionId, win, ac)
  // Wayland already opened a portal session. A second getSources would ask again.
  try {
    if (!wayland) {
      const sources = await desktopCapturer.getSources({ types: ['screen'] })
      if (ac.signal.aborted) return { ok: false, error: 'ended' }
      if (!sources[0]) {
        onFailed()
        return { ok: false, error: 'cannot-capture' }
      }
    }
    const revoke = () => {
      if (host?.events !== ac || !host.sessionControl) return false
      host.sessionControl = false
      host.permission = 'view'
      void releaseHeldInput()
      console.info('[remote]', sessionId, 'host revoked control')
      void postSignal(base, token, sessionId, { type: 'host-ready', permission: 'view', control: false })
      return true
    }
    await showSessionBanner(onStop, revoke, {
      requester,
      controlling: sessionControl,
      away: awayView && !sessionControl,
    }, ac.signal)
  } catch {
    if (ac.signal.aborted) return { ok: false, error: 'ended' }
    onFailed()
    return { ok: false, error: 'cannot-capture' }
  }
  if (ac.signal.aborted) return { ok: false, error: 'ended' }
  notify()
  return { ok: true }
}

export function stopRemoteHost(sessionId?: string): void {
  if (sessionId) {
    // A start on its way to a picture ends where it is: the question to the
    // person closes, and the checks that follow see it was withdrawn.
    const start = starting.get(sessionId)
    start?.withdrawn.abort()
    if (host && host.sessionId !== sessionId) return
    // Not on this screen and not on its way here, while another start is:
    // the capture helper is that one's, and stays.
    if (!host && !start && starting.size > 0) return
    // Still at the question: no capture is open for it yet, so what is
    // running belongs to nobody or to an earlier session, and stays.
    if (!host && start && !start.ownsCapture) return
  }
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
  notify()
}

/** Sharing was switched off for this computer: nothing on its way starts. */
export function withdrawRemoteStarts(): void {
  for (const sessionId of [...starting.keys()]) stopRemoteHost(sessionId)
}

/**
 * The person at this computer stops sharing. Nothing of this screen is shown
 * from here on: the session that is live ends, and so does one still on its
 * way (its question open, or seconds from its first picture). A start on its
 * way used to go on, and showed the screen after Stop sharing was chosen.
 */
export async function stopRemoteHostAndTell(): Promise<void> {
  const current = host
  const onTheWay = [...starting.entries()]
    .filter(([sessionId]) => sessionId !== current?.sessionId)
    // Told only at this computer's own Loki, like every other request from here.
    .map(([sessionId, start]) => ({ sessionId, base: pinnedLokiOrigin(start.base), token: start.token }))
  withdrawRemoteStarts()
  if (current) stopRemoteHost(current.sessionId)
  await Promise.all([
    ...(current ? [endOnServer(current.base, current.token, current.sessionId)] : []),
    ...onTheWay.flatMap((s) => (s.base ? [endOnServer(s.base, s.token, s.sessionId)] : [])),
  ])
}
