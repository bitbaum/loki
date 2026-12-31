/**
 * Whether this computer has what the Wayland capture needs.
 *
 * The capture helper answers for itself, so the answer and the path a real
 * session takes cannot drift apart. It asks the desktop only which
 * interfaces it offers: no dialog, no session, no picture.
 */
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import {
  captureFamily,
  sanitizeCaptureParts,
  type CaptureFamily,
  type CapturePart,
} from '@/lib/remote-capture'
import { hasProgram, portalEnvironment, portalScript } from './remote-input'

export type CaptureReadiness = {
  ok: boolean
  missing: CapturePart[]
  /** Where frames are encoded: in the helper, or by the gst-launch-1.0 command. */
  path: 'in-process' | 'command' | null
  /** Versions of the desktop's screen and input interfaces. 0 is absent. */
  screencast: number
  remote: number
  at: number
}

// A yes is asked again every few minutes. A no is asked again soon, so a
// part installed a moment ago, or a desktop service that was still starting,
// does not keep the screen hidden.
const READY_FRESH_MS = 5 * 60_000
const NOT_READY_FRESH_MS = 30_000
const PROBE_TIMEOUT_MS = 20_000

let last: CaptureReadiness | null = null
let running: Promise<CaptureReadiness | null> | null = null
let family: CaptureFamily | null = null

/** Pure: the helper's one line of JSON to a readiness, or null when it is not one. */
export function parseProbe(stdout: string, now = Date.now()): CaptureReadiness | null {
  const line = stdout.split('\n').find((candidate) => candidate.trim().startsWith('{'))
  if (!line) return null
  try {
    const raw = JSON.parse(line) as Record<string, unknown>
    if (typeof raw.ok !== 'boolean') return null
    const path = raw.path === 'in-process' || raw.path === 'command' ? raw.path : null
    const screencast = Number.isSafeInteger(raw.screencast) ? Number(raw.screencast) : 0
    const remote = Number.isSafeInteger(raw.remote) ? Number(raw.remote) : 0
    const missing = sanitizeCaptureParts(raw.missing)
    // Programs that can encode a picture are no use on a desktop that does
    // not hand its screen to apps.
    if (screencast <= 0 && !missing.includes('desktop-sharing')) missing.push('desktop-sharing')
    return {
      ok: raw.ok && path !== null && missing.length === 0,
      missing,
      path,
      screencast,
      remote,
      at: now,
    }
  } catch {
    return null
  }
}

function ask(): Promise<CaptureReadiness | null> {
  return new Promise((resolve) => {
    if (!hasProgram('python3')) {
      const at = Date.now()
      return resolve({ ok: false, missing: ['python'], path: null, screencast: 0, remote: 0, at })
    }
    const script = portalScript()
    if (!existsSync(script)) return resolve(null)
    execFile(
      'python3',
      [script, 'probe'],
      { timeout: PROBE_TIMEOUT_MS, env: portalEnvironment(process.env), maxBuffer: 64 * 1024 },
      (_error, stdout) => resolve(parseProbe(String(stdout ?? ''))),
    )
  })
}

const listeners = new Set<() => void>()

/**
 * Told when an answer differs from the one before: a part installed a moment
 * ago, or a desktop that had not answered the first time. This computer's
 * report then goes out at once. It used to carry the old answer until its
 * own turn came, five to ten minutes later, and Loki refused every try to
 * see the screen meanwhile.
 */
export function onCaptureReadinessChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Pure: whether Loki or a person would read the two answers differently. */
export function readinessDiffers(before: CaptureReadiness | null, after: CaptureReadiness): boolean {
  if (!before) return true
  return (
    before.ok !== after.ok ||
    before.path !== after.path ||
    before.screencast !== after.screencast ||
    before.remote !== after.remote ||
    [...before.missing].sort().join() !== [...after.missing].sort().join()
  )
}

/**
 * Ask the helper now. Resolves to the newest answer, or null when there is
 * none yet. `askNow` is the helper itself; a test passes a stand-in.
 */
export function refreshCaptureReadiness(
  askNow: () => Promise<CaptureReadiness | null> = ask,
): Promise<CaptureReadiness | null> {
  if (running) return running
  const attempt = askNow().then((result) => {
    // No answer is not a no: keep what was known.
    if (result) {
      const differs = readinessDiffers(last, result)
      last = result
      if (differs) for (const listener of listeners) listener()
    }
    if (running === attempt) running = null
    return last
  })
  running = attempt
  return attempt
}

/**
 * The newest answer, or null before the first one. Asks again in the
 * background when the answer is old; never blocks.
 */
export function captureReadiness(now = Date.now()): CaptureReadiness | null {
  const freshFor = last?.ok ? READY_FRESH_MS : NOT_READY_FRESH_MS
  if (!last || now - last.at > freshFor) void refreshCaptureReadiness()
  return last
}

/** Whose package names apply on this computer. Read once. */
export function hostFamily(): CaptureFamily {
  if (family) return family
  try {
    family = captureFamily(readFileSync('/etc/os-release', 'utf8'))
  } catch {
    family = 'other'
  }
  return family
}
