/**
 * What this machine can do with its screen. The heartbeat sends it, and
 * Control is offered from that report, not from whether the machine is
 * listed as a server.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ScreenCapability } from '@/lib/remote-capability'
import { asCaptureFamily, sanitizeCaptureParts } from '@/lib/remote-capture'
import { captureReadiness, hostFamily, type CaptureReadiness } from './capture-probe'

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

/** The helper's last word, if it is still fresh. */
export function readHelperCapability(now = Date.now()): ScreenCapability | null {
  try {
    const raw = JSON.parse(readFileSync(FILE, 'utf8')) as {
      graphical?: unknown
      portal?: unknown
      canShareScreen?: unknown
      missing?: unknown
      family?: unknown
      at?: unknown
    }
    if (typeof raw.at !== 'number' || now - raw.at > FRESH_MS) return null
    if (typeof raw.graphical !== 'boolean' || typeof raw.portal !== 'boolean') return null
    const missing = sanitizeCaptureParts(raw.missing)
    const family = asCaptureFamily(raw.family)
    return {
      graphical: raw.graphical,
      portal: raw.portal,
      ...(typeof raw.canShareScreen === 'boolean' ? { canShareScreen: raw.canShareScreen } : {}),
      ...(missing.length > 0 ? { missing } : {}),
      ...(missing.length > 0 && family ? { family } : {}),
    }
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
  const graphical = graphicalSession()
  const portal = graphical && portalPresent()
  return {
    graphical,
    portal,
    canShareScreen: graphical && capturePathAvailable(),
    ...(graphical ? captureGap() : {}),
  }
}
