// WebRTC host for live view and control (src/lib/remote-session).
// Electron is imported lazily: the headless cloud builder loads the poller
// under plain Node and must not pull Electron in.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseRemoteInput, parseRemoteSignal, type RemotePermission } from '@/lib/remote-session'
import { iceServersFromEnv } from '@/lib/remote-session'
import { readScreenShareSettings } from './computer-screen-share'
import { applyRemoteInput } from './remote-input'

type Host = {
  sessionId: string
  permission: RemotePermission
  base: string
  token: string
  window: import('electron').BrowserWindow
  events: AbortController
}

let host: Host | null = null
let stopBanner: (() => void) | null = null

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

async function postSignal(base: string, token: string, sessionId: string, signal: unknown) {
  await fetch(`${base}/api/remote/sessions/${sessionId}/signal`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'host', signal }),
  }).catch(() => {})
}

async function listen(base: string, token: string, sessionId: string, win: import('electron').BrowserWindow, ac: AbortController) {
  const res = await fetch(`${base}/api/remote/sessions/${sessionId}/signal?role=host`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
    signal: ac.signal,
  }).catch(() => null)
  if (!res?.body) return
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
}

function resourceFile(name: string): string {
  const { app } = require('electron') as typeof import('electron')
  const { is } = require('@electron-toolkit/utils') as typeof import('@electron-toolkit/utils')
  if (is.dev) return join(__dirname, '..', '..', 'resources', name)
  return join(process.resourcesPath, name)
}

function preloadFile(): string {
  const mjs = join(__dirname, '../preload/remote.mjs')
  return existsSync(mjs) ? mjs : join(__dirname, '../preload/remote.js')
}

async function showSessionBanner(stop: () => void) {
  const { BrowserWindow } = await import('electron')
  const banner = new BrowserWindow({
    width: 360,
    height: 88,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    webPreferences: { sandbox: true },
  })
  const html = `<!doctype html><html><body style="margin:0;font:14px sans-serif;background:#1a1a1a;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:12px 16px;height:100vh;box-sizing:border-box">
    <span>Someone is using this computer from Loki.</span>
    <button id="stop" style="min-height:44px;padding:0 16px">Stop</button>
    <script>document.getElementById('stop').onclick=()=>{ fetch('loki-stop://stop') }</script>
  </body></html>`
  await banner.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  banner.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  banner.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('loki-stop:')) {
      e.preventDefault()
      stop()
    }
  })
  stopBanner = () => {
    if (!banner.isDestroyed()) banner.close()
  }
}

export async function startRemoteHost(
  base: string,
  token: string,
  sessionId: string,
  permission: RemotePermission,
): Promise<{ ok: boolean; error?: string }> {
  const settings = readScreenShareSettings()
  if (!settings.show) {
    await postSignal(base, token, sessionId, { type: 'need-consent', reason: 'not-shared' })
    return { ok: false, error: 'Show this screen in Loki is off.' }
  }
  if (permission === 'control' && !settings.control) {
    permission = 'view'
  }
  stopRemoteHost()
  let electron: typeof import('electron')
  try {
    electron = await import('electron')
  } catch {
    return { ok: false, error: 'This builder has no screen.' }
  }
  const { BrowserWindow, session, desktopCapturer } = electron
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] })
    callback({ video: sources[0] })
  })
  const win = new BrowserWindow({
    show: false,
    width: 320,
    height: 200,
    webPreferences: {
      preload: preloadFile(),
      sandbox: false,
      contextIsolation: true,
    },
  })
  const ice = encodeURIComponent(JSON.stringify(iceServersFromEnv()))
  const file = resourceFile('remote-host.html')
  await win.loadFile(file, { query: { session: sessionId, permission, ice: JSON.stringify(iceServersFromEnv()) } })
  void ice
  const ac = new AbortController()
  host = { sessionId, permission, base, token, window: win, events: ac }

  const { ipcMain } = electron
  const onSignal = (_e: unknown, signal: unknown) => {
    const parsed = parseRemoteSignal(signal)
    if (parsed.ok) void postSignal(base, token, sessionId, parsed.signal)
  }
  const onInput = (_e: unknown, raw: unknown) => {
    if (host?.permission !== 'control') return
    if (!readScreenShareSettings().control) return
    const parsed = parseRemoteInput(raw)
    if (parsed.ok) void applyRemoteInput(parsed.input)
  }
  const onFailed = () => {
    void postSignal(base, token, sessionId, { type: 'need-consent', reason: 'cannot-capture' })
  }
  ipcMain.removeAllListeners('remote-host-signal')
  ipcMain.removeAllListeners('remote-host-input')
  ipcMain.removeAllListeners('remote-host-failed')
  ipcMain.on('remote-host-signal', onSignal)
  ipcMain.on('remote-host-input', onInput)
  ipcMain.on('remote-host-failed', onFailed)

  void listen(base, token, sessionId, win, ac)
  await showSessionBanner(() => {
    void fetch(`${base}/api/remote/sessions/${sessionId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ stop: true }),
    }).catch(() => {})
    stopRemoteHost(sessionId)
  })
  notify()
  return { ok: true }
}

export function stopRemoteHost(sessionId?: string): void {
  if (sessionId && host && host.sessionId !== sessionId) return
  if (host) {
    host.events.abort()
    if (!host.window.isDestroyed()) host.window.close()
    host = null
  }
  stopBanner?.()
  stopBanner = null
  notify()
}
