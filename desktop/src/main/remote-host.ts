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
import { machineId } from './machine-id'
import { readScreenShareSettings } from './computer-screen-share'
import { applyRemoteInput, releaseRemoteInput, remoteControlAvailable } from './remote-input'

type Host = {
  sessionId: string
  permission: RemotePermission
  base: string
  token: string
  window: import('electron').BrowserWindow
  events: AbortController
  beat: ReturnType<typeof setInterval>
  watch: ReturnType<typeof setInterval>
}

let host: Host | null = null
let stopBanner: (() => void) | null = null
let captureSession: import('electron').Session | null = null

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
    'X-Loki-Machine': machineId(),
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
  while (!ac.signal.aborted) {
    const res = await fetch(`${base}/api/remote/sessions/${sessionId}/signal?role=host`, {
      headers: { ...hostHeaders(token), Accept: 'text/event-stream' },
      signal: ac.signal,
    }).catch(() => null)
    if (!res?.body) {
      if (ac.signal.aborted) return
      stopRemoteHost(sessionId)
      return
    }
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    while (!ac.signal.aborted) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      const parts = buf.split('\n\n')
      buf = parts.pop() ?? ''
      for (const part of parts) {
        const line = part.split('\n').find((l) => l.startsWith('data: '))
        if (!line) continue
        try {
          const signal = JSON.parse(line.slice(6))
          if (!win.isDestroyed()) win.webContents.send('remote-viewer-signal', signal)
          if (signal?.type === 'hangup') stopRemoteHost(sessionId)
        } catch {
          /* ignore */
        }
      }
    }
    if (!ac.signal.aborted) {
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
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
  const { BrowserWindow, ipcMain } = await import('electron')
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

async function endOnServer(base: string, token: string, sessionId: string) {
  await fetch(`${base}/api/remote/sessions/${sessionId}`, {
    method: 'POST',
    headers: hostHeaders(token),
    body: JSON.stringify({ stop: true }),
  }).catch(() => {})
}

export async function startRemoteHost(
  base: string,
  token: string,
  sessionId: string,
  _permission: RemotePermission,
): Promise<{ ok: boolean; error?: string }> {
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
  const settings = readScreenShareSettings()
  if (!settings.show) {
    await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'not-shared' })
    return { ok: false, error: 'Show this screen in Loki is off.' }
  }
  if (permission === 'control' && (!settings.control || !remoteControlAvailable())) {
    permission = 'view'
  }
  stopRemoteHost()
  let electron: typeof import('electron')
  try {
    electron = await import('electron')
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
  const beat = setInterval(() => {
    void fetch(`${base}/api/remote/sessions/${sessionId}`, {
      method: 'POST',
      headers: hostHeaders(token),
      body: JSON.stringify({ beat: true }),
    }).catch(() => {})
  }, 15_000)
  const watch = setInterval(() => {
    if (!readScreenShareSettings().show) {
      void endOnServer(base, token, sessionId)
      stopRemoteHost(sessionId)
    }
  }, 1000)
  host = { sessionId, permission, base, token, window: win, events: ac, beat, watch }

  const { ipcMain } = electron
  const onSignal = (_e: unknown, signal: unknown) => {
    const parsed = parseRemoteSignal(signal)
    if (!parsed.ok) return
    if (parsed.signal.type === 'host-ready' && permission === 'control' && !remoteControlAvailable()) {
      parsed.signal.control = false
    }
    void postSignal(base, token, sessionId, parsed.signal)
  }
  const onInput = (_e: unknown, raw: unknown) => {
    if (host?.permission !== 'control') return
    if (!readScreenShareSettings().control) return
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
