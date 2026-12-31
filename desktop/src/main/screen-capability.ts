/**
 * What this machine can do with its screen. The heartbeat sends it, and
 * Control is offered from that report, not from whether the machine is
 * listed as a server.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { sanitizeScreenCapability, type ScreenCapability } from '@/lib/screen-report'
import { captureReadiness, hostFamily, type CaptureReadiness } from './capture-probe'
import { readRestoreToken } from './remote-grant'
import { hasProgram } from './remote-input'

const FILE = join(homedir(), '.loki', 'screen-capability.json')
const FRESH_MS = 30_000

export function graphicalSession(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (platform === 'darwin' || platform === 'win32') return true
  return Boolean(env.WAYLAND_DISPLAY || env.DISPLAY)
}

export function portalPresent(
  platform: NodeJS.Platform = process.platform,
): boolean {
  // The desktop portal is a Linux path. macOS and Windows can show the
  // screen; keyboard and mouse control is not supported there yet.
  if (platform !== 'linux') return false
  const runtime = process.env.XDG_RUNTIME_DIR
  if (runtime && existsSync(join(runtime, 'bus'))) return true
  return existsSync('/run/dbus/system_bus_socket')
}

/**
 * Pure: the helper's file to its report, or null when it is too old or not
 * one. Read with the same reading the server uses, so that a part added to the
 * report reaches the heartbeat without being named here again.
 */
export function helperCapabilityFrom(text: string, now = Date.now()): ScreenCapability | null {
  try {
    const raw = JSON.parse(text) as { at?: unknown } | null
    if (!raw || typeof raw.at !== 'number' || now - raw.at > FRESH_MS) return null
    return sanitizeScreenCapability(raw) ?? null
  } catch {
    return null
  }
}

/** The helper's last word, if it is still fresh. */
export function readHelperCapability(now = Date.now()): ScreenCapability | null {
  try {
    return helperCapabilityFrom(readFileSync(FILE, 'utf8'), now)
  } catch {
    return null
  }
}

export function writeHelperCapability(cap: ScreenCapability): void {
  mkdirSync(join(homedir(), '.loki'), { recursive: true })
  writeFileSync(FILE, JSON.stringify({ ...cap, at: Date.now() }), { mode: 0o600 })
}

function waylandReadiness(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): CaptureReadiness | null {
  return platform === 'linux' && env.WAYLAND_DISPLAY ? captureReadiness() : null
}

/**
 * A picture can be taken on Wayland through the portal, on X11 through
 * DISPLAY, and on macOS and Windows through the desktop capturer.
 *
 * On Wayland a session bus is not enough: the capture's own programs and
 * the desktop's sharing service must be there too. The capture helper says
 * whether they are. Until its first answer, a few seconds after start, this
 * keeps the earlier rule.
 */
export function capturePathAvailable(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  readiness: CaptureReadiness | null = waylandReadiness(env, platform),
): boolean {
  if (platform === 'darwin' || platform === 'win32') return true
  if (env.WAYLAND_DISPLAY) return portalPresent(platform) && (readiness ? readiness.ok : true)
  return Boolean(env.DISPLAY)
}

/** What the capture lacks here, for the card that explains it. Empty when nothing is known to be missing. */
export function captureGap(
  readiness: CaptureReadiness | null = waylandReadiness(process.env, process.platform),
): Pick<ScreenCapability, 'missing' | 'family'> {
  if (!readiness || readiness.ok || readiness.missing.length === 0) return {}
  return { missing: readiness.missing, family: hostFamily() }
}

/**
 * Whether keyboard and mouse can be used here: the desktop's own input
 * interface on Wayland, xdotool on X11, and not yet on macOS and Windows.
 * On Wayland nothing is said before the capture helper's first answer, or
 * when it could not ask the desktop at all: no answer is not a no.
 */
export function controlReport(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  readiness: CaptureReadiness | null = waylandReadiness(env, platform),
  has: (name: string) => boolean = hasProgram,
): Pick<ScreenCapability, 'canControl' | 'controlLack'> {
  if (platform !== 'linux') return { canControl: false, controlLack: 'system' }
  if (env.WAYLAND_DISPLAY) {
    if (!readiness) return {}
    if (readiness.remote > 0) return { canControl: true }
    const asked = !readiness.missing.includes('python') && !readiness.missing.includes('python-gi')
    return asked ? { canControl: false, controlLack: 'desktop-input' } : {}
  }
  if (!env.DISPLAY) return {}
  return has('xdotool') ? { canControl: true } : { canControl: false, controlLack: 'xdotool' }
}

/**
 * Wayland only: whether the desktop still keeps the person's earlier yes, so
 * that its own question does not open again. Only that it is kept: the
 * permission itself never leaves this computer.
 */
export function standingReport(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  read: (mode: 'view' | 'control') => string = readRestoreToken,
): Pick<ScreenCapability, 'standing'> {
  if (platform !== 'linux' || !env.WAYLAND_DISPLAY) return {}
  return { standing: { view: Boolean(read('view')), control: Boolean(read('control')) } }
}

/**
 * What this process sees of its own screen. Loki Desktop sends it with its
 * heartbeat and the screen helper writes it for the agent: one report, built
 * in one place.
 */
export function ownScreenCapability(): ScreenCapability {
  const graphical = graphicalSession()
  if (!graphical) return { graphical, portal: false, canShareScreen: false }
  return {
    graphical,
    portal: portalPresent(),
    canShareScreen: capturePathAvailable(),
    ...captureGap(),
    ...controlReport(),
    ...standingReport(),
  }
}

/** Prefer the graphical helper; otherwise what this process can see. */
export function screenCapability(): ScreenCapability {
  const helper = readHelperCapability()
  if (helper) {
    return {
      ...helper,
      canShareScreen: helper.canShareScreen ?? (helper.graphical && capturePathAvailable()),
    }
  }
  // A headless agent with DISPLAY set is not the screen. Only the graphical
  // helper, or Loki Desktop itself, reports a screen.
  if (!process.versions.electron) return { graphical: false, portal: false, canShareScreen: false }
  return ownScreenCapability()
}
