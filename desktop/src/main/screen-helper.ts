/**
 * Screen and input helper for a machine whose agent is already running
 * (Tlonix's loki-agent). It lives in the graphical session, shares the
 * screen when asked, and never starts a second agent.
 *
 * The token and the machine key go only to the Loki origin this process
 * was started with. A caller cannot name another address.
 */
import { createServer, type Server } from 'node:net'
import { chmodSync, mkdirSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { APP_URL } from '@/config/brand'
import type { ScreenInput } from '@/lib/computer-screen'
import {
  captureGap,
  capturePathAvailable,
  graphicalSession,
  portalPresent,
  writeHelperCapability,
} from './screen-capability'
import {
  pinnedLokiOrigin,
  startRemoteHost,
  stopRemoteHost,
  stopRemoteHostAndTell,
  withdrawRemoteStarts,
} from './remote-host'
import { loadToken } from './token-store'

export const helperSocket = () => join(homedir(), '.loki', 'screen-helper.sock')

const MAX_LINE = 8_192

let server: Server | null = null
let beat: ReturnType<typeof setInterval> | null = null

function configuredBase(): string {
  return (process.env.LOKI_WEB_URL || APP_URL).replace(/\/$/, '')
}

function report() {
  const graphical = graphicalSession()
  const portal = graphical && portalPresent()
  writeHelperCapability({
    graphical,
    portal,
    canShareScreen: graphical && capturePathAvailable(),
    ...(graphical ? captureGap() : {}),
  })
}

export function startScreenHelper(): void {
  report()
  beat = setInterval(report, 10_000)
  const path = helperSocket()
  mkdirSync(join(homedir(), '.loki'), { recursive: true })
  try {
    unlinkSync(path)
  } catch {
    /* first start */
  }
  server = createServer((socket) => {
    let buf = ''
    socket.on('error', () => socket.destroy())
    socket.on('data', (chunk) => {
      buf += String(chunk)
      if (buf.length > MAX_LINE) {
        socket.end(JSON.stringify({ ok: false, error: 'request too large' }) + '\n')
        return
      }
      const nl = buf.indexOf('\n')
      if (nl < 0) return
      const line = buf.slice(0, nl)
      socket.pause()
      void handle(line).then(
        (answer) => socket.end(JSON.stringify(answer) + '\n'),
        () => socket.end(JSON.stringify({ ok: false, error: 'Screen sharing could not start.' }) + '\n'),
      )
    })
  })
  server.on('error', () => {
    server = null
  })
  server.listen(path, () => chmodSync(path, 0o600))
}

async function handle(line: string): Promise<{ ok: boolean; error?: string }> {
  let msg: {
    type?: string
    sessionId?: string
    permission?: 'view' | 'control'
    base?: string
    input?: ScreenInput
  }
  try {
    msg = JSON.parse(line) as typeof msg
  } catch {
    return { ok: false, error: 'bad request' }
  }
  if (!msg || typeof msg !== 'object') return { ok: false, error: 'bad request' }
  if (msg.base && !pinnedLokiOrigin(msg.base))
    return { ok: false, error: 'That address is not this computer’s Loki.' }
  const base = configuredBase()
  if (msg.type === 'remote_stop' && msg.sessionId) {
    stopRemoteHost(msg.sessionId)
    return { ok: true }
  }
  if (msg.type === 'remote_revoke') {
    // The agent has taken the saved permission away. What this session still
    // shows, or still asks the person, ends with it, and the server is told.
    withdrawRemoteStarts()
    await stopRemoteHostAndTell()
    return { ok: true }
  }
  if (msg.type === 'screen_start' || msg.type === 'screen_stop' || msg.type === 'screen_input') {
    return { ok: false, error: 'The older screen path is not offered by the helper.' }
  }
  if (msg.type !== 'remote_start' || !msg.sessionId) return { ok: false, error: 'unknown request' }
  const token = loadToken()
  if (!token) return { ok: false, error: 'This computer is not signed in to Loki.' }
  return startRemoteHost(base, token, msg.sessionId, msg.permission === 'control' ? 'control' : 'view')
}

export function stopScreenHelper(): void {
  if (beat) clearInterval(beat)
  beat = null
  server?.close()
  server = null
  try {
    unlinkSync(helperSocket())
  } catch {
    /* gone */
  }
}

/**
 * Ask the helper in this graphical session to host. Used by the headless agent.
 * `waitMs`: a start waits for the person's answer, so its limit is long; a
 * request the helper does at once can give a short one.
 */
export async function askScreenHelper(
  payload: {
    type:
      | 'remote_start'
      | 'remote_stop'
      | 'remote_revoke'
      | 'screen_start'
      | 'screen_stop'
      | 'screen_input'
      | 'pair_confirm'
    sessionId?: string
    permission?: 'view' | 'control'
    base: string
    input?: ScreenInput
  },
  waitMs = 180_000,
): Promise<{ ok: boolean; error?: string }> {
  const { connect } = await import('node:net')
  return new Promise((resolve) => {
    const socket = connect(helperSocket())
    const timer = setTimeout(() => {
      socket.destroy()
      resolve({ ok: false, error: 'The screen helper did not answer.' })
    }, waitMs)
    socket.on('error', () => {
      clearTimeout(timer)
      resolve({ ok: false, error: 'No screen helper is running in this graphical session.' })
    })
    socket.on('connect', () => socket.write(JSON.stringify(payload) + '\n'))
    let buf = ''
    socket.on('data', (chunk) => {
      buf += String(chunk)
    })
    socket.on('end', () => {
      clearTimeout(timer)
      try {
        resolve(JSON.parse(buf) as { ok: boolean; error?: string })
      } catch {
        resolve({ ok: false, error: 'The screen helper did not answer.' })
      }
    })
  })
}
