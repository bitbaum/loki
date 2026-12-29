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
import { graphicalSession, portalPresent, writeHelperCapability } from './screen-capability'
import { pinnedLokiOrigin, startRemoteHost, stopRemoteHost } from './remote-host'
import { loadToken } from './token-store'
import { askPairLocally, pairThisMachine } from './pair-this-machine'

export const helperSocket = () => join(homedir(), '.loki', 'screen-helper.sock')

const MAX_LINE = 8_192

let server: Server | null = null
let beat: ReturnType<typeof setInterval> | null = null

function configuredBase(): string {
  return (process.env.LOKI_WEB_URL || APP_URL).replace(/\/$/, '')
}

function report() {
  const graphical = graphicalSession()
  writeHelperCapability({ graphical, portal: graphical && portalPresent() })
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
      buf = buf.slice(nl + 1)
      void handle(line).then((answer) => socket.end(JSON.stringify(answer) + '\n'))
    })
  })
  server.on('error', () => {
    server = null
  })
  server.listen(path, () => chmodSync(path, 0o600))
  const token = loadToken()
  if (token) {
    void pairThisMachine({ base: configuredBase(), token, ask: askPairLocally })
  }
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
  if (msg.base && !pinnedLokiOrigin(msg.base))
    return { ok: false, error: 'That address is not this computer’s Loki.' }
  const base = configuredBase()
  if (msg.type === 'pair_confirm') {
    const token = loadToken()
    if (!token) return { ok: false, error: 'This computer is not signed in to Loki.' }
    return pairThisMachine({ base, token, ask: askPairLocally })
  }
  if (msg.type === 'remote_stop' && msg.sessionId) {
    stopRemoteHost(msg.sessionId)
    return { ok: true }
  }
  if (msg.type === 'screen_start' || msg.type === 'screen_stop' || msg.type === 'screen_input') {
    const token = loadToken()
    if (!token) return { ok: false, error: 'This computer is not signed in to Loki.' }
    const share = await import('./computer-screen-share')
    if (msg.type === 'screen_start') share.startScreen(base, token)
    else if (msg.type === 'screen_stop') share.stopScreen()
    else if (msg.input) return share.pressScreen(msg.input)
    else return { ok: false, error: 'bad request' }
    return { ok: true }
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

/** Ask the helper in this graphical session to host. Used by the headless agent. */
export async function askScreenHelper(payload: {
  type: 'remote_start' | 'remote_stop' | 'screen_start' | 'screen_stop' | 'screen_input' | 'pair_confirm'
  sessionId?: string
  permission?: 'view' | 'control'
  base: string
  input?: ScreenInput
}): Promise<{ ok: boolean; error?: string }> {
  const { connect } = await import('node:net')
  return new Promise((resolve) => {
    const socket = connect(helperSocket())
    const timer = setTimeout(() => {
      socket.destroy()
      resolve({ ok: false, error: 'The screen helper did not answer.' })
    }, 180_000)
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
