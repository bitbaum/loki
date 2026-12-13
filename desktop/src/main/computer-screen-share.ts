// The computer's screen in Loki, runner side (src/lib/computer-screen has the
// why and the flow).
//
// Capture runs only while someone watches (screen_start → screen_stop) and
// only when the person AT this computer turned "Show this screen in Loki" on
// in the tray. Pressing taps and keys needs "Let Loki take over" too. Both
// switches live in ~/.loki/screen-share.json, written only by the tray, so a
// phone can ask but never say yes on the computer's behalf.
//
// Electron is imported lazily: this module is reached from the poller, which
// the headless cloud builder runs under plain Node (see the browser_task note
// in poller.ts). There it answers "no-display" and captures nothing.

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  captureSize,
  SCREEN_FPS,
  SCREEN_JPEG_QUALITY,
  xdotoolCalls,
  type ScreenInput,
  type ScreenOffReason,
} from '@/lib/computer-screen'

export type ScreenShareSettings = { show: boolean; control: boolean }

const SETTINGS_FILE = join(homedir(), '.loki', 'screen-share.json')
/** An unchanged screen is still sent this often, so a viewer knows it is live. */
const HEARTBEAT_MS = 10_000

export function readScreenShareSettings(): ScreenShareSettings {
  try {
    const raw = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')) as Partial<ScreenShareSettings>
    const show = raw.show === true
    return { show, control: show && raw.control === true }
  } catch {
    return { show: false, control: false }
  }
}

/** Written by the tray only: the person at this computer. */
export function writeScreenShareSettings(next: ScreenShareSettings): void {
  mkdirSync(join(homedir(), '.loki'), { recursive: true })
  const settings = { show: next.show, control: next.show && next.control }
  writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2) + '\n', { mode: 0o600 })
}

type Loop = { timer: ReturnType<typeof setInterval>; base: string; token: string }
let loop: Loop | null = null
let busy = false
let seq = 0
let lastImage = ''
let lastSentAt = 0
let lastOff: ScreenOffReason | null = null

async function post(base: string, token: string, body: Record<string, unknown>): Promise<void> {
  await fetch(`${base}/api/screen/frame`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => { /* transient: the next tick sends again */ })
}

async function sendOff(base: string, token: string, reason: ScreenOffReason, detail?: string) {
  // Once per change, then with the heartbeat, so the viewer's words stay true.
  if (lastOff === reason && Date.now() - lastSentAt < HEARTBEAT_MS) return
  lastOff = reason
  lastSentAt = Date.now()
  lastImage = ''
  await post(base, token, { state: 'off', reason, ...(detail ? { detail } : {}) })
}

async function tick(base: string, token: string, force: boolean): Promise<void> {
  if (busy) return
  busy = true
  try {
    const settings = readScreenShareSettings()
    if (!settings.show) return await sendOff(base, token, 'not-shared')
    let electron: typeof import('electron')
    try {
      electron = await import('electron')
      if (!electron.desktopCapturer || !electron.screen) throw new Error('no electron')
    } catch {
      return await sendOff(base, token, 'no-display')
    }
    const display = electron.screen.getPrimaryDisplay()
    // xdotool and the picture both work in device pixels.
    const screenWidth = Math.round(display.size.width * display.scaleFactor)
    const screenHeight = Math.round(display.size.height * display.scaleFactor)
    const size = captureSize({ width: screenWidth, height: screenHeight })
    const sources = await electron.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
    const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0]
    const img = source?.thumbnail
    if (!img || img.isEmpty()) return await sendOff(base, token, 'cannot-capture')
    const image = img.toJPEG(SCREEN_JPEG_QUALITY).toString('base64')
    if (!force && image === lastImage && Date.now() - lastSentAt < HEARTBEAT_MS) return
    lastImage = image
    lastSentAt = Date.now()
    lastOff = null
    const { width, height } = img.getSize()
    await post(base, token, {
      state: 'live',
      seq: ++seq,
      image,
      width,
      height,
      screenWidth,
      screenHeight,
      control: settings.control,
    })
  } catch (e) {
    await sendOff(base, token, 'cannot-capture', (e as Error).message.slice(0, 200))
  } finally {
    busy = false
  }
}

/** A viewer is watching: capture now, then SCREEN_FPS times a second. */
export function startScreen(base: string, token: string): void {
  if (loop && loop.base === base && loop.token === token) {
    void tick(base, token, true) // a new viewer gets a frame at once
    return
  }
  stopScreen()
  loop = { base, token, timer: setInterval(() => void tick(base, token, false), 1000 / SCREEN_FPS) }
  void tick(base, token, true)
}

export function stopScreen(): void {
  if (loop) clearInterval(loop.timer)
  loop = null
  lastImage = ''
  lastOff = null
}

function hasProgram(name: string): boolean {
  const dirs = (process.env.PATH ?? '').split(':').concat(['/usr/bin', '/usr/local/bin'])
  return dirs.some((d) => d && existsSync(join(d, name)))
}

function run(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) =>
    execFile(bin, args, { timeout: 5000 }, (err) => (err ? reject(err) : resolve())),
  )
}

/** Press a tap, key or text on this computer, if its person allowed it. */
export async function pressScreen(input: ScreenInput): Promise<{ ok: boolean; error?: string }> {
  if (!readScreenShareSettings().control) {
    return { ok: false, error: 'Taking over is off on this computer (tray: “Let Loki take over”).' }
  }
  if (process.platform !== 'linux') {
    return { ok: false, error: `Taking over is not available on ${process.platform} yet; watching is.` }
  }
  if (!process.env.DISPLAY) {
    return { ok: false, error: 'Taking over needs an X11 session (DISPLAY is not set).' }
  }
  if (!hasProgram('xdotool')) {
    return { ok: false, error: 'Taking over needs xdotool on this computer: sudo apt install xdotool' }
  }
  try {
    for (const args of xdotoolCalls(input)) await run('xdotool', args)
    // Show the result of the press without waiting for the next tick.
    if (loop) setTimeout(() => loop && void tick(loop.base, loop.token, true), 150)
    return { ok: true }
  } catch (e) {
    return { ok: false, error: `xdotool failed: ${(e as Error).message.slice(0, 200)}` }
  }
}
