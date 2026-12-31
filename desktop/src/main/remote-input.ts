/**
 * Press pointer, keys, scroll and clipboard on this computer.
 * X11: xdotool. Wayland: only the approved RemoteDesktop portal.
 * Never a shell string. Input is applied one event at a time.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { RemoteInput } from '@/lib/remote-session'

export function hasProgram(name: string): boolean {
  const dirs = (process.env.PATH ?? '')
    .split(':')
    .concat(['/usr/bin', '/usr/local/bin', '/run/current-system/sw/bin'])
  return dirs.some((d) => d && existsSync(join(d, name)))
}

function run(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) =>
    execFile(bin, args, { timeout: 5000 }, (err) => (err ? reject(err) : resolve())),
  )
}

const X_BUTTON: Record<string, string> = { left: '1', middle: '2', right: '3' }

// Mousemove --sync waits for a *change* even when the pointer is
// already on the click target. Repeated moves must not delay a release.
function xdotoolFor(input: RemoteInput): string[][] {
  switch (input.kind) {
    case 'move':
      return [['mousemove', String(input.x), String(input.y)]]
    case 'down':
      return [
        ['mousemove', String(input.x), String(input.y)],
        ['mousedown', X_BUTTON[input.button] ?? '1'],
      ]
    case 'up':
      return [['mouseup', X_BUTTON[input.button] ?? '1']]
    case 'tap':
      return [
        ['mousemove', String(input.x), String(input.y)],
        ['click', input.button === 'right' ? '3' : '1'],
      ]
    case 'scroll': {
      const dir = input.dy < 0 ? '4' : '5'
      return [
        ['mousemove', String(input.x), String(input.y)],
        ['click', '--repeat', String(Math.abs(input.dy) || 1), dir],
      ]
    }
    case 'key':
      return [[input.down ? 'keydown' : 'keyup', xKey(input.key)]]
    case 'type':
      return [['type', '--delay', '8', '--', input.text]]
    case 'clipboard':
      return []
  }
}

function xKey(key: string): string {
  const map: Record<string, string> = {
    Enter: 'Return',
    Escape: 'Escape',
    Backspace: 'BackSpace',
    Tab: 'Tab',
    ' ': 'space',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    PageUp: 'Page_Up',
    PageDown: 'Page_Down',
    Delete: 'Delete',
    Home: 'Home',
    End: 'End',
    Shift: 'Shift_L',
    Control: 'Control_L',
    Alt: 'Alt_L',
    Meta: 'Super_L',
    CapsLock: 'Caps_Lock',
  }
  return map[key] ?? key
}

/** Linux input keycodes for letters, digits, punctuation and modifiers. */
export function linuxKey(key: string): number {
  const map: Record<string, number> = {
    Escape: 1,
    '1': 2,
    '2': 3,
    '3': 4,
    '4': 5,
    '5': 6,
    '6': 7,
    '7': 8,
    '8': 9,
    '9': 10,
    '0': 11,
    '-': 12,
    '=': 13,
    Backspace: 14,
    Tab: 15,
    q: 16,
    w: 17,
    e: 18,
    r: 19,
    t: 20,
    y: 21,
    u: 22,
    i: 23,
    o: 24,
    p: 25,
    '[': 26,
    ']': 27,
    Enter: 28,
    Control: 29,
    a: 30,
    s: 31,
    d: 32,
    f: 33,
    g: 34,
    h: 35,
    j: 36,
    k: 37,
    l: 38,
    ';': 39,
    "'": 40,
    '`': 41,
    Shift: 42,
    '\\': 43,
    z: 44,
    x: 45,
    c: 46,
    v: 47,
    b: 48,
    n: 49,
    m: 50,
    ',': 51,
    '.': 52,
    '/': 53,
    Meta: 125,
    Alt: 56,
    ' ': 57,
    CapsLock: 58,
    ArrowUp: 103,
    ArrowLeft: 105,
    ArrowRight: 106,
    ArrowDown: 108,
    Home: 102,
    End: 107,
    PageUp: 104,
    PageDown: 109,
    Delete: 111,
  }
  if (map[key] != null) return map[key]
  const lower = key.length === 1 ? key.toLowerCase() : key
  return map[lower] ?? 0
}

function keysym(key: string): number {
  if (/^F([1-9]|1[0-2])$/.test(key)) return 0xffbd + Number(key.slice(1))
  const code = key.codePointAt(0)
  if (code !== undefined && String.fromCodePoint(code) === key) {
    if (code === 10 || code === 13) return 0xff0d
    if (code === 9) return 0xff09
    return code <= 255 ? code : 0x01000000 + code
  }
  const map: Record<string, number> = {
    Enter: 0xff0d,
    Escape: 0xff1b,
    Backspace: 0xff08,
    Tab: 0xff09,
    ArrowUp: 0xff52,
    ArrowDown: 0xff54,
    ArrowLeft: 0xff51,
    ArrowRight: 0xff53,
    Home: 0xff50,
    End: 0xff57,
    PageUp: 0xff55,
    PageDown: 0xff56,
    Delete: 0xffff,
    CapsLock: 0xffe5,
    Shift: 0xffe1,
    Control: 0xffe3,
    Alt: 0xffe9,
    Meta: 0xffeb,
  }
  return map[key] ?? 0
}

async function setClipboard(text: string): Promise<void> {
  if (hasProgram('wl-copy')) {
    await new Promise<void>((resolve, reject) => {
      const child = execFile('wl-copy', [], { timeout: 3000 }, (err) => (err ? reject(err) : resolve()))
      child.stdin?.end(text)
    })
    return
  }
  if (hasProgram('xclip')) {
    await new Promise<void>((resolve, reject) => {
      const child = execFile('xclip', ['-selection', 'clipboard'], { timeout: 3000 }, (err) =>
        err ? reject(err) : resolve(),
      )
      child.stdin?.end(text)
    })
  }
}

let queue: Promise<void> = Promise.resolve()
let inputGeneration = 0
const heldKeys = new Set<string>()
const heldButtons = new Set<string>()
let portal: ChildProcess | null = null
let portalReady = false
let portalStream: { width: number; height: number; x: number; y: number } | null = null
// A static desktop may emit only one frame while Electron loads.
let pendingFrame: Buffer | null = null
const endListeners = new Set<() => void>()
const frameListeners = new Set<(jpeg: Buffer) => void>()

export function portalStreamSize(): { width: number; height: number; x: number; y: number } | null {
  return portalStream
}

export function onPortalFrame(cb: (jpeg: Buffer) => void, ended: () => void): () => void {
  endListeners.add(ended)
  frameListeners.add(cb)
  if (pendingFrame) cb(pendingFrame)
  pendingFrame = null
  return () => {
    endListeners.delete(ended)
    frameListeners.delete(cb)
  }
}

export function portalScript(): string {
  const packed = join(process.resourcesPath ?? '', 'remote-portal.py')
  if (existsSync(packed)) return packed
  return join(__dirname, '..', '..', 'resources', 'remote-portal.py')
}

let portalMode: 'view' | 'control' = 'view'
let portalStatus = ''
let portalMissing: string[] = []

// The picture must follow the desktop's yes at once. The helper checks its
// own parts before it asks, so this wait is not spent starting programs.
const FIRST_FRAME_MS = 5000

/**
 * Why the last attempt ended, in the capture helper's fixed words:
 * declined, timed-out, missing-parts, portal-unavailable, no-stream,
 * pipewire, pipeline or no-frame. Empty when it did not say.
 */
export function portalLastStatus(): string {
  return portalStatus
}

/** With missing-parts: which parts, in the helper's own names. */
export function portalLastMissing(): string[] {
  return portalMissing
}

// AppImage bundles libraries for Electron, not for Ubuntu's system
// Python, PyGObject and GStreamer. Preserve the session bus and Wayland,
// and leave the Nix wrapper's explicit plugin paths intact.
export function portalEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...source }
  if (env.APPIMAGE || env.APPDIR) {
    for (const key of ['LD_LIBRARY_PATH', 'PYTHONHOME', 'PYTHONPATH', 'GI_TYPELIB_PATH',
      'GST_PLUGIN_PATH', 'GST_PLUGIN_PATH_1_0', 'GST_PLUGIN_SYSTEM_PATH',
      'GST_PLUGIN_SYSTEM_PATH_1_0', 'GST_PLUGIN_SCANNER', 'GST_PLUGIN_SCANNER_1_0']) {
      delete env[key]
    }
    env.PATH = '/usr/bin:/bin:' + (env.PATH ?? '')
  }
  return env
}

async function ensurePortal(mode: 'view' | 'control' = 'control'): Promise<boolean> {
  if (portalReady && portal && !portal.killed && portalMode === mode) return true
  if (portalReady && portalMode !== mode) {
    portal?.kill()
    portal = null
    portalReady = false
  }
  portalMode = mode
  portalStream = null
  portalStatus = ''
  portalMissing = []
  if (!hasProgram('python3')) {
    portalStatus = 'missing-parts'
    portalMissing = ['python']
    console.warn('[remote] portal', mode, 'python3 is not installed')
    return false
  }
  const script = portalScript()
  if (!existsSync(script)) {
    portalStatus = 'helper-missing'
    console.warn('[remote] portal', mode, 'the capture helper is not in this build')
    return false
  }
  const { readRestoreToken, saveRestoreToken } = await import('./remote-grant')
  const restore = readRestoreToken(mode)
  console.info('[remote] starting portal', mode, restore ? 'saved permission' : 'no saved permission')
  const child = spawn('python3', [script, mode], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...portalEnvironment(process.env),
      LOKI_PORTAL_FRAMES: process.env.WAYLAND_DISPLAY ? '1' : '0',
      LOKI_PORTAL_RESTORE: restore,
    },
  })
  // A revoked session can close stdin before the process exit arrives.
  child.stdin?.on('error', () => {
    if (portal === child) child.kill()
  })
  portal = child
  pendingFrame = null
  // Only stderr and status are diagnostics. Never log the metadata
  // handshake (it carries a restore token), frame bytes or input.
  const secrets = new Set([restore].filter(Boolean))
  const redact = (line: string) => {
    for (const secret of secrets) line = line.replaceAll(secret, '[redacted]')
    return line
  }
  const diagnostic = (line: string) => console.warn('[remote] portal', mode, redact(line))
  let failSetup = () => {}
  createInterface({ input: child.stderr, crlfDelay: Infinity }).on('line', (line) => {
    // A stage is a name and the milliseconds since the helper started: where
    // the time went, from the desktop's answer to the first picture.
    if (line.startsWith('stage ')) return console.info('[remote] portal', mode, redact(line))
    if (line.startsWith('capture-error ')) {
      const code = line.slice('capture-error '.length).trim().split(/\s+/)[0]
      if (code && portal === child) portalStatus = code
      diagnostic(line)
      // Before the first picture this ends the wait now, not after it.
      return failSetup()
    }
    diagnostic(line)
  })
  const ready = await new Promise<boolean>((resolve) => {
    let timer = setTimeout(() => resolve(false), 120_000)
    let pending = Buffer.alloc(0)
    let sawReady = false
    failSetup = () => {
      clearTimeout(timer)
      resolve(false)
    }
    // A program may be present but unable to start. In that case Node
    // emits error without necessarily emitting exit.
    child.once('error', (error) => {
      diagnostic(error.message)
      failSetup()
    })
    child.stdout?.on('data', (buf: Buffer) => {
      if (portal !== child) return
      pending = Buffer.concat([pending, buf])
      if (!sawReady) {
        const nl = pending.indexOf(10)
        if (nl > 65536 || (nl < 0 && pending.length > 65536)) return failSetup()
        if (nl < 0) return
        const line = pending.subarray(0, nl).toString('utf8')
        pending = pending.subarray(nl + 1)
        if (line.startsWith('status ')) {
          diagnostic(line)
          const [code = '', parts = ''] = line.slice(7).trim().split(/\s+/)
          portalStatus = code
          if (code === 'missing-parts') portalMissing = parts.split(',').filter(Boolean)
          return failSetup()
        }
        if (!line.startsWith('metadata ')) return failSetup()
        const json = line.slice(9).trim()
        try {
          const parsed = JSON.parse(json) as {
            width?: number
            height?: number
            x?: number
            y?: number
            restore?: string
          }
          if (!Number.isSafeInteger(parsed.width) || !Number.isSafeInteger(parsed.height)
            || Number(parsed.width) <= 0 || Number(parsed.height) <= 0) return failSetup()
          portalStream = {
            width: Number(parsed.width) || 0,
            height: Number(parsed.height) || 0,
            x: Number(parsed.x) || 0,
            y: Number(parsed.y) || 0,
          }
          if (typeof parsed.restore === 'string' && parsed.restore) {
            secrets.add(parsed.restore)
            saveRestoreToken(mode, parsed.restore)
          }
        } catch {
          // Never log the response, which may include a restore token.
          return failSetup()
        }
        sawReady = true
        clearTimeout(timer)
        console.info('[remote] portal metadata received', mode)
        timer = setTimeout(() => {
          if (!portalStatus) portalStatus = 'no-frame'
          diagnostic('No first frame within 5 seconds')
          resolve(false)
        }, FIRST_FRAME_MS)
      }
      while (pending.length >= 4) {
        const size = pending.readUInt32BE(0)
        if (size < 4 || size > 32 * 1024 * 1024) {
          diagnostic('Invalid frame length')
          child.kill()
          return failSetup()
        }
        if (pending.length < 4 + size) break
        const jpeg = pending.subarray(4, 4 + size)
        pending = pending.subarray(4 + size)
        if (jpeg.readUInt16BE(0) !== 0xffd8 || jpeg.readUInt16BE(size - 2) !== 0xffd9) continue
        if (!portalReady) {
          clearTimeout(timer)
          resolve(true)
        }
        if (!frameListeners.size) pendingFrame = jpeg
        for (const listener of frameListeners) listener(jpeg)
      }
    })
    child.on('close', (code, signal) => {
      if (portal === child) {
        console.warn('[remote] portal exited', mode, code, signal)
        portalReady = false
        portalStream = null
        portal = null
        pendingFrame = null
        for (const ended of endListeners) ended()
      }
      clearTimeout(timer)
      resolve(false)
    })
  })
  if (portal !== child) return false
  if (!ready || child.exitCode !== null || child.signalCode !== null) {
    child.kill()
    portalStream = null
    portal = null
    portalReady = false
    return false
  }
  portalReady = true
  return true
}

function sendPortal(payload: Record<string, unknown>): void {
  portal?.stdin?.write(JSON.stringify(payload) + '\n')
}

export function remoteControlAvailable(): boolean {
  if (process.platform !== 'linux') return false
  if (process.env.WAYLAND_DISPLAY) return portalReady
  return hasProgram('xdotool')
}

/** Start the Wayland portal before offering control. A refusal stays refused. */
export async function prepareRemoteControl(): Promise<boolean> {
  if (process.platform !== 'linux') return false
  if (process.env.WAYLAND_DISPLAY) {
    // A refused portal stays refused. Falling through to ydotool would take
    // the keyboard after the person said no.
    return ensurePortal('control')
  }
  return hasProgram('xdotool')
}

/** View only: screen cast, no keyboard or mouse. */
export async function prepareRemoteView(): Promise<boolean> {
  if (process.platform !== 'linux') return true
  if (process.env.WAYLAND_DISPLAY) return ensurePortal('view')
  return true
}

/** Drop events still waiting, including ones queued while the portal dialog was open. */
export function dropRemoteInput(): void {
  inputGeneration += 1
  queue = Promise.resolve()
}

let appliedInputs = 0
/** How many input events reached the computer. Tests read this. */
export function remoteInputAppliedCount(): number {
  return appliedInputs
}

async function applyOne(input: RemoteInput): Promise<void> {
  // An input event must never reopen a revoked session or use another backend.
  const wayland = Boolean(process.env.WAYLAND_DISPLAY)
  if (wayland && (!portalReady || portalMode !== 'control' || !portal || portal.killed)) return
  appliedInputs += 1
  if (input.kind === 'clipboard') {
    await setClipboard(input.text)
    return
  }
  if (input.kind === 'key') {
    if (input.down) heldKeys.add(input.key)
    else heldKeys.delete(input.key)
  }
  if (input.kind === 'down') heldButtons.add(input.button)
  if (input.kind === 'up') heldButtons.delete(input.button)

  if (wayland) {
    if (input.kind === 'key') sendPortal({ kind: 'key', keysym: keysym(input.key), down: input.down })
    else if (input.kind === 'type') {
      for (const ch of input.text) {
        sendPortal({ kind: 'key', keysym: keysym(ch), down: true })
        sendPortal({ kind: 'key', keysym: keysym(ch), down: false })
      }
    } else sendPortal(input as unknown as Record<string, unknown>)
    return
  }
  if (!wayland && hasProgram('xdotool')) {
    for (const args of xdotoolFor(input)) await run('xdotool', args)
    return
  }
  if (hasProgram('ydotool')) {
    if (input.kind === 'move' || input.kind === 'down' || input.kind === 'up' || input.kind === 'tap') {
      await run('ydotool', ['mousemove', '--absolute', '-x', String(input.x), '-y', String(input.y)])
    }
    if (input.kind === 'down') {
      await run('ydotool', ['click', input.button === 'right' ? '0x41' : '0x40'])
      return
    }
    if (input.kind === 'up') {
      await run('ydotool', ['click', input.button === 'right' ? '0x81' : '0x80'])
      return
    }
    if (input.kind === 'tap') {
      await run('ydotool', ['click', input.button === 'right' ? '0xC1' : '0xC0'])
      return
    }
    if (input.kind === 'type') {
      await run('ydotool', ['type', '--key-delay', '8', '--', input.text])
      return
    }
    if (input.kind === 'scroll') {
      await run('ydotool', ['mousemove', '--wheel', '-x', '0', '-y', String(-input.dy)])
      return
    }
    if (input.kind === 'key') {
      const code = linuxKey(input.key)
      if (!code) throw new Error('that key cannot be pressed')
      await run('ydotool', ['key', `${code}:${input.down ? 1 : 0}`])
    }
    return
  }
  throw new Error('no input tool')
}

export function applyRemoteInput(input: RemoteInput): Promise<void> {
  const born = inputGeneration
  const next = queue.then(() => {
    if (born !== inputGeneration) return
    return applyOne(input)
  })
  queue = next.catch(() => {})
  return next
}

export async function releaseHeldInput(): Promise<void> {
  dropRemoteInput()
  for (const key of [...heldKeys]) {
    await applyOne({ kind: 'key', key, down: false }).catch(() => {})
  }
  for (const button of [...heldButtons]) {
    await applyOne({ kind: 'up', x: 0, y: 0, button: button as 'left' | 'right' | 'middle' }).catch(
      () => {},
    )
  }
  heldKeys.clear()
  heldButtons.clear()
}

export async function releaseRemoteInput(): Promise<void> {
  const closing = portal
  await releaseHeldInput()
  if (portal !== closing) return
  if (portal) {
    sendPortal({ kind: 'quit' })
    portal.kill()
    portal = null
  }
  pendingFrame = null
  portalReady = false
  portalStream = null
}
