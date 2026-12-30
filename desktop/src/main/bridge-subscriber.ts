/**
 * Bridge SSE subscriber for the desktop main process.
 *
 * Opens a long-lived connection to the Loki event bridge (Hetzner-hosted
 * Postgres LISTEN → SSE fanout) and watches for pending_commands INSERT
 * events. When one fires for our user, we wake the long-poll loop via the
 * supplied callback so the queued command drains in <500ms instead of waiting
 * up to 25s for the next long-poll tick to return.
 *
 * Why this exists alongside the long-poller in poller.ts:
 *   - SSE is the fast path. p50 latency target <500ms.
 *   - Long-poll is the safety net. If the bridge drops events, network blips,
 *     or the user is on an older daemon, the long-poll still drains the queue
 *     within 25s. Belt-and-braces by design.
 *   - We do NOT receive command bodies via SSE — only "table=pending_commands
 *     op=INSERT k=<id>" notifications. The body comes from the existing
 *     /api/control/commands long-poll endpoint, which already has the
 *     atomic claim semantics (FOR UPDATE SKIP LOCKED). Reusing that endpoint
 *     means we don't have two execution paths to keep in sync.
 *
 * Bridge wire format (defined in bridge/src/server.ts):
 *   event: hello \n data: {userId, serverTime} \n\n      — sent on connect
 *   event: change \n data: <ChangeEvent json> \n id: 42 \n\n  — per row change
 *   : ping <ms> \n\n                                       — heartbeat comment
 *
 * Reconnect strategy:
 *   - On disconnect: exponential backoff starting at 1s, capped at 30s
 *   - On a rejected token (401/403): it keeps trying, slowly (15s doubling
 *     to 5 min). It used to stop for good after ONE rejection, and a bridge
 *     that answered 401 for a moment (a restart, its database away) left the
 *     runner deaf until someone restarted it: on 11 Dec 2026 keys and
 *     resizes typed in the browser were dropped for hours while the machine
 *     went on reporting. A token that really is revoked costs one small
 *     request every five minutes and says why in the status.
 *   - On successful connect: reset backoff to 1s
 *   - Last-Event-ID header sent on reconnect so the bridge replays events we
 *     missed during the gap (bridge buffers 1000 events; gap larger than that
 *     is rare and would require a manual reload anyway — but the long-poll
 *     safety net catches it regardless).
 */

import { request as httpsRequest } from 'https'
import { request as httpRequest } from 'http'
import { URL } from 'url'
import { BRIDGE_URL } from '@/config/brand'
import {
  isKnownTable,
  TABLE_PENDING_COMMANDS,
  type ChangeEvent,
  type RawKeyEvent,
  type ResizeEvent,
} from '@/lib/event-stream-types'

/** Public hook callbacks. Kept narrow — the subscriber's job is detection,
 *  not action. The poller decides what to do when it gets the signal. */
export interface BridgeSubscriberCallbacks {
  /** Called when a pending_commands INSERT event arrives for our user.
   *  The poller's job is to immediately drain the queue. */
  onCommandPending: (commandId: string) => void
  /** Fast-lane raw keystroke for the interactive terminal — write verbatim to
   *  the tab's PTY. Non-durable: just deliver, no ack. */
  onRawKey?: (event: RawKeyEvent) => void
  /** Fast-lane terminal resize for the tab's PTY. */
  onResize?: (event: ResizeEvent) => void
  /** Optional: called whenever the connection state changes, for status UI. */
  onStateChange?: (state: BridgeSubscriberState) => void
  /** Stable machine id (R914) sent on `/sse?machine=...` so fast-lane events
   *  can target a specific laptop or server. */
  machineId?: string
  /** True for an always-on user server (`LOKI_RUNNER_AS=server`). */
  isServer?: boolean
}

export type BridgeSubscriberState =
  | { mode: 'idle' }
  | { mode: 'connecting' }
  | { mode: 'connected' }
  | {
      mode: 'reconnecting'
      backoffMs: number
      lastError: string | null
      /** The bridge refused the token. Still retrying; the person may need a new one. */
      rejected?: boolean
    }

interface Handle {
  stop: () => void
}

// Resolve the bridge URL: env override (for local dev pointing at a localhost
// bridge) → BRIDGE_URL constant from brand.ts (production). Same precedence
// the web client uses; see src/lib/event-stream.ts.
export function resolveBridgeUrl(): string | null {
  const override = (process.env.LOKI_BRIDGE_URL ?? '').trim()
  if (override.length > 0) return override
  const web = (process.env.LOKI_WEB_URL ?? '').trim()
  if (web) {
    try {
      const host = new URL(web).hostname
      if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return null
    } catch {
      return null
    }
  }
  return BRIDGE_URL
}

/**
 * Which presence channel this runner registers on the bridge.
 *
 * SSOT with the runtime-state heartbeat: a `box-*` version is the cloud
 * builder; everything else is this computer. An explicit env overrides both
 * so a mis-labelled unit can still be corrected without a code change.
 */
export function resolveRunnerPresenceChannel(): 'cloud' | 'local' {
  const env = (process.env.LOKI_RUNNER_PRESENCE_CHANNEL ?? '').trim()
  if (env === 'cloud' || env === 'local') return env
  const version = (process.env.LOKI_RUNNER_VERSION ?? '').trim()
  if (version === 'box' || version.startsWith('box-') || version.startsWith('box/')) {
    return 'cloud'
  }
  return 'local'
}

// The bridge emits a `: ping` heartbeat every 25s (bridge/src/server.ts). If no
// bytes at all (data OR ping) arrive within this window, the socket is half-dead
// — laptop sleep, Wi-Fi flap, or a proxy idle-drop where no FIN/RST reaches us.
// We tear it down and reconnect rather than sit on a dead connection forever
// (the bug that left the runner "connected" in its own mind while the bridge had
// already marked it offline). 60s ≈ 2.4 missed pings: tolerates one slow tick,
// still recovers fast.
const SSE_IDLE_TIMEOUT_MS = 60_000

export const BRIDGE_RETRY = {
  firstMs: 1_000,
  capMs: 30_000,
  rejectedFirstMs: 15_000,
  rejectedCapMs: 5 * 60_000,
} as const

/**
 * How long to wait before the next attempt. Pure. A dropped connection
 * doubles from 1s to 30s; a refused token waits longer (15s to 5 min) and is
 * never the end: there is no answer after which the runner stops trying.
 */
export function nextBridgeRetryMs(previousMs: number, why: 'dropped' | 'rejected'): number {
  if (why === 'rejected') {
    return Math.min(Math.max(previousMs * 2, BRIDGE_RETRY.rejectedFirstMs), BRIDGE_RETRY.rejectedCapMs)
  }
  return Math.min(Math.max(previousMs * 2, BRIDGE_RETRY.firstMs), BRIDGE_RETRY.capMs)
}

/**
 * Start an SSE subscription. Idempotent semantics live in the caller (the
 * poller). The returned `stop` aborts the current request and prevents any
 * pending reconnect from firing.
 */
export function startBridgeSubscriber(
  token: string,
  callbacks: BridgeSubscriberCallbacks,
): Handle {
  let aborted = false
  let currentReq: ReturnType<typeof httpsRequest> | null = null
  let reconnectTimer: NodeJS.Timeout | null = null
  let backoffMs: number = BRIDGE_RETRY.firstMs
  let lastEventId = 0

  const url = resolveBridgeUrl()
  if (!url) {
    return { stop: () => {} }
  }
  const baseUrl = new URL(url)
  const isHttps = baseUrl.protocol === 'https:'
  const requestFn = isHttps ? httpsRequest : httpRequest

  function setState(state: BridgeSubscriberState) {
    callbacks.onStateChange?.(state)
  }

  function scheduleReconnect(error: string | null, why: 'dropped' | 'rejected' = 'dropped') {
    if (aborted) return
    // A refusal waits at least its own first step, whatever came before.
    const waitMs = why === 'rejected' ? Math.max(backoffMs, BRIDGE_RETRY.rejectedFirstMs) : backoffMs
    setState({
      mode: 'reconnecting',
      backoffMs: waitMs,
      lastError: error,
      ...(why === 'rejected' ? { rejected: true } : {}),
    })
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      backoffMs = nextBridgeRetryMs(waitMs, why)
      connect()
    }, waitMs)
  }

  function connect() {
    if (aborted) return
    setState({ mode: 'connecting' })

    // Token rides as a query param: EventSource (browser) can't set headers,
    // and the bridge auth flow is symmetric across browser + desktop for the
    // same reason. The cleartext-in-URL concern is bounded — TLS hides it
    // from the network, server logs are within our trust boundary.
    const sseUrl = new URL(baseUrl)
    sseUrl.searchParams.set('token', token)
    // Tag this as the runner connection so the bridge counts it toward
    // connection-based presence ("Loki Desktop online"). Browser /control tabs
    // open the same bridge without this flag and must NOT flip the badge.
    // See docs/architecture/connection-presence.md.
    sseUrl.searchParams.set('client', 'runner')
    // Channel must match the heartbeat's channel (runtime-state keys off
    // LOKI_RUNNER_VERSION's box- prefix). Defaulting to "local" while the
    // box-runner heartbeats as "cloud" made applyHeartbeatExpiry clear BOTH
    // sides — /terminal then said "Cloud builder offline" while the journal
    // still said connected and was shipping work. Env wins; otherwise infer.
    sseUrl.searchParams.set('channel', resolveRunnerPresenceChannel())
    if (callbacks.machineId) sseUrl.searchParams.set('machine', callbacks.machineId)
    if (callbacks.isServer) sseUrl.searchParams.set('role', 'server')

    // One connection attempt schedules at most one reconnect. Destroying a
    // half-dead socket can fire both 'timeout' and 'error'/'end'; without this
    // guard each would spawn its own reconnect and we'd leak overlapping sockets.
    let settled = false
    let req: ReturnType<typeof httpsRequest> | null = null
    const fail = (reason: string | null, why: 'dropped' | 'rejected' = 'dropped') => {
      if (settled) return
      settled = true
      if (req && !req.destroyed) req.destroy()
      scheduleReconnect(reason, why)
    }

    req = requestFn(
      {
        method: 'GET',
        hostname: sseUrl.hostname,
        port: sseUrl.port || (isHttps ? 443 : 80),
        path: `${sseUrl.pathname}${sseUrl.search}`,
        headers: {
          Accept: 'text/event-stream',
          'Cache-Control': 'no-cache',
          // Replay buffered events we missed during a prior disconnect.
          // The bridge keeps a 1000-event ring buffer.
          ...(lastEventId > 0 ? { 'Last-Event-ID': String(lastEventId) } : {}),
        },
      },
      (res) => {
        if (res.statusCode === 401 || res.statusCode === 403) {
          // Refused, not finished: say why and try again later (see the
          // reconnect strategy above). Stopping here is what left a machine
          // reporting but deaf.
          res.resume()
          fail(
            `Bridge rejected token (HTTP ${res.statusCode}). If this stays, mint a new one in Settings → Agent tokens.`,
            'rejected',
          )
          return
        }
        if (res.statusCode !== 200) {
          res.resume()
          fail(`HTTP ${res.statusCode}`)
          return
        }

        setState({ mode: 'connected' })
        backoffMs = BRIDGE_RETRY.firstMs // successful connect — reset backoff

        let buffer = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          buffer += chunk
          // SSE frames are delimited by \n\n. Split, parse each complete
          // frame, keep the last partial in the buffer for the next chunk.
          const parts = buffer.split('\n\n')
          buffer = parts.pop() ?? ''
          for (const frame of parts) {
            handleFrame(frame)
          }
        })
        res.on('end', () => fail('connection closed by server'))
        res.on('error', (err) => fail(err.message))
      },
    )

    req.on('error', (err) => fail(err.message))

    // Heartbeat watchdog — the core self-heal. Node resets this socket timer on
    // every byte received (real data OR the bridge's 25s ping), so it only fires
    // when the stream has gone genuinely silent. On fire we destroy + reconnect,
    // instead of trusting a 'close'/'error' event that a half-dead socket never
    // emits. This is what turns "offline forever" into "offline for <SSE_IDLE
    // _TIMEOUT_MS + backoff>".
    req.setTimeout(SSE_IDLE_TIMEOUT_MS, () => {
      fail('idle timeout — no heartbeat from bridge')
    })
    // OS-level keepalive: probe a dead peer between heartbeats so a vanished
    // network is detected even faster than the idle timeout.
    req.on('socket', (socket) => {
      socket.setKeepAlive(true, 15_000)
    })

    req.end()
    currentReq = req
  }

  function handleFrame(frame: string) {
    let eventType = 'message'
    let data = ''
    for (const line of frame.split('\n')) {
      if (line.startsWith(':')) continue // comment / heartbeat
      if (line.startsWith('event:')) {
        eventType = line.slice(6).trim()
      } else if (line.startsWith('data:')) {
        data += (data ? '\n' : '') + line.slice(5).trim()
      } else if (line.startsWith('id:')) {
        const parsed = parseInt(line.slice(3).trim(), 10)
        if (Number.isFinite(parsed)) lastEventId = parsed
      }
    }
    // Fast-lane (non-durable) events: distinct SSE event names, no replay.
    // Deliver straight to the PTY callbacks; never touch the command path.
    if (eventType === 'rawkey' || eventType === 'resize') {
      if (!data) return
      try {
        const ev = JSON.parse(data) as { ch?: string; m?: string }
        if (ev.m && callbacks.machineId && ev.m !== callbacks.machineId) return
        const myChannel = (process.env.LOKI_RUNNER_PRESENCE_CHANNEL ?? 'local').trim()
        if (!ev.m && ev.ch && (ev.ch === 'cloud' || ev.ch === 'local') && myChannel !== ev.ch) return
        if (eventType === 'rawkey') callbacks.onRawKey?.(ev as RawKeyEvent)
        else callbacks.onResize?.(ev as ResizeEvent)
      } catch {
        // Bad payload — drop it; a lost keystroke is re-typed.
      }
      return
    }

    if (eventType !== 'change' || !data) return

    let event: ChangeEvent
    try {
      event = JSON.parse(data) as ChangeEvent
    } catch {
      return
    }
    if (!isKnownTable(event.t)) return
    if (event.t === TABLE_PENDING_COMMANDS && event.op === 'INSERT') {
      try {
        callbacks.onCommandPending(event.k)
      } catch {
        // Callback errors must not break the stream. The poller has its own
        // error handling; we just deliver.
      }
    }
  }

  connect()

  return {
    stop: () => {
      aborted = true
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      if (currentReq && !currentReq.destroyed) {
        currentReq.destroy()
      }
      currentReq = null
      setState({ mode: 'idle' })
    },
  }
}
