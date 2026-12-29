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
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  captureSize,
  SCREEN_FPS,
  SCREEN_JPEG_QUALITY,
  xdotoolCalls,
  ydotoolCalls,
  type ScreenInput,
  type ScreenOffReason,
} from '@/lib/computer-screen'
import { machineId } from './machine-id'

export type ScreenShareSettings = { show: boolean; control: boolean }

const SETTINGS_FILE = join(homedir(), '.loki', 'screen-share.json')
/** An unchanged screen is still sent this often, so a viewer knows it is live. */
const HEARTBEAT_MS = 10_000

/** Control lasts for this process only. It is never read back from disk. */
let liveControl = false

export function readScreenShareSettings(): ScreenShareSettings {
  try {
    const raw = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')) as Partial<ScreenShareSettings>
    const show = raw.show === true
    return { show, control: show && liveControl }
  } catch {
    return { show: false, control: false }
  }
}

/** Written by the tray only: the person at this computer. Control is not stored. */
export function writeScreenShareSettings(next: ScreenShareSettings): void {
  liveControl = next.show && next.control
  mkdirSync(join(homedir(), '.loki'), { recursive: true })
  writeFileSync(SETTINGS_FILE, JSON.stringify({ show: next.show, control: false }, null, 2) + '\n', {
    mode: 0o600,
  })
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
    body: JSON.stringify({ ...body, machineId: machineId() }),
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

async function captureHeadlessDisplay(): Promise<{
  image: string
  width: number
  height: number
  screenWidth: number
  screenHeight: number
} | null> {
  if (process.platform !== 'linux' || !process.env.DISPLAY) return null
  const out = join(tmpdir(), `loki-screen-${process.pid}.jpg`)
  try {
    if (hasProgram('scrot')) {
      await run('scrot', ['-o', '-q', String(SCREEN_JPEG_QUALITY), out])
    } else if (hasProgram('import')) {
      await run('import', ['-window', 'root', '-quality', String(SCREEN_JPEG_QUALITY), out])
    } else {
      return null
    }
    const buf = readFileSync(out)
    if (!buf.length) return null
    return {
      image: buf.toString('base64'),
      width: 1280,
      height: 720,
      screenWidth: 1280,
      screenHeight: 720,
    }
  } catch {
    return null
  }
}

async function tick(base: string, token: string, force: boolean): Promise<void> {
  if (busy) return
  busy = true
  try {
    const settings = readScreenShareSettings()
    if (!settings.show) return await sendOff(base, token, 'not-shared')
    let electron: typeof import('electron') | null = null
    try {
      electron = await import('electron')
      if (!electron.desktopCapturer || !electron.screen) electron = null
    } catch {
      electron = null
    }
    let image = ''
    let width = 0
    let height = 0
    let screenWidth = 0
    let screenHeight = 0
    if (electron) {
      const display = electron.screen.getPrimaryDisplay()
      // xdotool/ydotool and the picture both work in device pixels.
      screenWidth = Math.round(display.size.width * display.scaleFactor)
      screenHeight = Math.round(display.size.height * display.scaleFactor)
      const size = captureSize({ width: screenWidth, height: screenHeight })
      const sources = await electron.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
      const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0]
      const img = source?.thumbnail
      if (!img || img.isEmpty()) return await sendOff(base, token, 'cannot-capture')
      image = img.toJPEG(SCREEN_JPEG_QUALITY).toString('base64')
      const sz = img.getSize()
      width = sz.width
      height = sz.height
    } else {
      const virtual = await captureHeadlessDisplay()
      if (!virtual) return await sendOff(base, token, 'no-display')
      image = virtual.image
      width = virtual.width
      height = virtual.height
      screenWidth = virtual.screenWidth
      screenHeight = virtual.screenHeight
    }
    if (!force && image === lastImage && Date.now() - lastSentAt < HEARTBEAT_MS) return
    lastImage = image
    lastSentAt = Date.now()
    lastOff = null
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
  const useX11 = Boolean(process.env.DISPLAY) && hasProgram('xdotool')
  const useWayland = !useX11 && hasProgram('ydotool')
  if (!useX11 && !useWayland) {
    return {
      ok: false,
      error: process.env.WAYLAND_DISPLAY
        ? 'Taking over on Wayland needs ydotool (or XWayland + xdotool).'
        : 'Taking over needs xdotool on X11 or ydotool on Wayland.',
    }
  }
  try {
    if (useX11) {
      for (const args of xdotoolCalls(input)) await run('xdotool', args)
    } else {
      for (const args of ydotoolCalls(input)) await run('ydotool', args)
    }
    // Show the result of the press quickly without waiting for the next slow tick.
    if (loop) setTimeout(() => loop && void tick(loop.base, loop.token, true), 120)
    return { ok: true }
  } catch (e) {
    const msg = (e as Error).message.slice(0, 200)
    if (!useX11 && /uinput|ydotoold|socket|permission/i.test(msg)) {
      return {
        ok: false,
        error: 'Wayland control needs ydotoold running with /dev/uinput access (on Tlonix or Ubuntu: enable ydotoold).',
      }
    }
    return {
      ok: false,
      error: `${useX11 ? 'xdotool' : 'ydotool'} failed: ${msg}`,
    }
  }
}
