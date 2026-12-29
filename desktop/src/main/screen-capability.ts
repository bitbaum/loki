/**
 * What this machine can do with its screen. The heartbeat sends it, and
 * Control is offered from that report, not from whether the machine is
 * listed as a server.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ScreenCapability } from '@/lib/remote-capability'

const FILE = join(homedir(), '.loki', 'screen-capability.json')
const FRESH_MS = 30_000

export function graphicalSession(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.WAYLAND_DISPLAY || env.DISPLAY)
}

export function portalPresent(): boolean {
  const runtime = process.env.XDG_RUNTIME_DIR
  if (runtime && existsSync(join(runtime, 'bus'))) return true
  return existsSync('/run/dbus/system_bus_socket') || graphicalSession()
}

/** The helper's last word, if it is still fresh. */
export function readHelperCapability(now = Date.now()): ScreenCapability | null {
  try {
    const raw = JSON.parse(readFileSync(FILE, 'utf8')) as { graphical?: unknown; portal?: unknown; at?: unknown }
    if (typeof raw.at !== 'number' || now - raw.at > FRESH_MS) return null
    if (typeof raw.graphical !== 'boolean' || typeof raw.portal !== 'boolean') return null
    return { graphical: raw.graphical, portal: raw.portal }
  } catch {
    return null
  }
}

export function writeHelperCapability(cap: ScreenCapability): void {
  mkdirSync(join(homedir(), '.loki'), { recursive: true })
  writeFileSync(FILE, JSON.stringify({ ...cap, at: Date.now() }), { mode: 0o600 })
}

/** Prefer the graphical helper; otherwise what this process can see. */
export function screenCapability(): ScreenCapability {
  const helper = readHelperCapability()
  if (helper) return helper
  const graphical = graphicalSession()
  return { graphical, portal: graphical && portalPresent() }
}
