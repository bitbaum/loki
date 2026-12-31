// Live-terminal frame streamer (runner side) — PTY-only, non-blocking.
//
// On peek_start the runner streams a tab's owned-PTY output to the cloud
// (/api/control/peek-frame → SSE viewer); on peek_stop it tears down. Streaming
// runs only while a viewer is watching (the cloud ref-counts viewers), so an
// unwatched fleet costs nothing.
//
// CRITICAL: peek must NEVER block the Node event loop. The runner's poller, the
// command acks, and every PTY all share one event loop. The old zellij path
// polled `dump-screen` via SYNCHRONOUS execSync (a focus-dance) on a 1s timer;
// on a detached/slow zellij session each call blocked the loop for seconds,
// starving the ack fetch until its 5s timeout fired → the command was never
// marked done → re-served forever → the whole runner wedged (every dispatch
// silently queued). That is removed. We stream ONLY owned PTYs, via
// executor.subscribe (pure in-memory, async) — the product direction anyway
// (agents run in Loki-owned PTYs since v0.8.3). A tab with no owned PTY
// gets one informational frame and no polling loop.

import { executor } from '@/lib/agent-execution'
import { bringHomeBack, homeLetGo, setHomeViewed } from './home-terminal'
import { isHomeTab, isPersonTab } from '@/lib/home-terminal'
import { TERMINAL_STREAM_HEARTBEAT_MS } from '@/lib/terminal-stream-timing'
import { isPtyBacked, peekPtyBuffer, runnerWorkspaceId } from './pty-runtime'
import { machineId } from './machine-id'
import { startTranscript, stopAllTranscripts, stopTranscript } from './transcript-streamer'

const MAX_FRAME = 256_000    // matches the cloud route's cap

/** `live`: a real stream of the PTY's bytes; false for the placeholder of a tab with no PTY yet. */
type Stream = { stop: () => void; replay?: () => void }

/** What a window shows for a tab with no AI tool in it. Terminal bytes: it brings its own carriage returns. */
const NO_AGENT = (tab: string): string =>
  `\r\n\x1b[2m[no live agent in "${tab}" — launch one from Control to watch it here]\x1b[0m\r\n`
const streams = new Map<string, Stream>()

const key = (tab: string) => tab.toLowerCase()
const runnerChannel = (): 'cloud' | 'local' | undefined => {
  const raw = (process.env.LOKI_RUNNER_PRESENCE_CHANNEL ?? 'local').trim()
  return raw === 'cloud' || raw === 'local' ? raw : undefined
}

async function postFrame(
  base: string,
  token: string,
  tab: string,
  seq: number,
  frame: string,
  append: boolean,
  /** The screen again for a window that just opened; windows already live ignore it. */
  join = false,
  heartbeat = false,
): Promise<void> {
  const channel = runnerChannel()
  await fetch(`${base}/api/control/peek-frame`, {
    method: 'POST',
    signal: AbortSignal.timeout(4_000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tab,
      seq,
      frame,
      append,
      ...(join ? { join: true } : {}),
      ...(heartbeat ? { heartbeat: true } : {}),
      ...(channel ? { channel } : {}),
      machineId: machineId(),
    }),
  }).catch(() => { /* transient — drop this delta; the stream self-heals */ })
}

/** A viewer waits for the home terminal's client to be attached again. */
let homeAwaited = false

export function startPeek(base: string, token: string, tab: string): void {
  if (isHomeTab(tab)) {
    setHomeViewed(true)
    // Its client was ended when the last viewer left (home-terminal). Attach
    // it again first; the window then gets the screen, or the line that says
    // nothing runs here when it could not be attached.
    if (!isPtyBacked(tab) && homeLetGo()) {
      homeAwaited = true
      void bringHomeBack().then(() => {
        if (!homeAwaited) return
        homeAwaited = false
        showPeek(base, token, tab)
      })
      return
    }
  }
  showPeek(base, token, tab)
}

function showPeek(base: string, token: string, tab: string): void {
  // The conversation view rides the same viewer lifecycle as the terminal:
  // every peek_start re-sends its snapshot, peek_stop ends both.
  // A shell has no conversation to read.
  if (!isPersonTab(tab)) startTranscript(base, token, tab)
  const running = streams.get(key(tab))
  if (running?.replay) {
    // Another window opened on a tab that is already streamed. The stream
    // stays as it is: restarting it sent every open window a reset, so
    // opening the session on a phone wiped the scrollback on the computer
    // (G, 11 Dec 2026). The new window gets the screen in a frame marked
    // `join`, which windows that are already live do not take.
    running.replay()
    return
  }
  // A placeholder from before the AI tool started: replace it with the real stream.
  if (running && isPtyBacked(tab)) {
    running.stop()
    streams.delete(key(tab))
  } else if (running) {
    // Still no AI tool in this tab: say so to the window that just opened.
    void postFrame(base, token, tab, 0, NO_AGENT(tab), false, true)
    return
  }
  if (isPtyBacked(tab)) {
    startPtyStream(base, token, tab)
  } else {
    // No owned PTY for this tab. Do NOT run a synchronous zellij dump-screen
    // peek — it blocks the event loop and wedges the poller (see header). Send
    // one async info frame and register a no-op stream so repeated peek_starts
    // don't pile up. peek_start still acks instantly.
    void postFrame(base, token, tab, 0, NO_AGENT(tab), false)
    streams.set(key(tab), { stop: () => {} })
  }
}

/** True byte stream from the owned PTY. Replays the retained buffer as one
 *  initial frame (so the viewer sees current state), then streams live deltas. */
function startPtyStream(base: string, token: string, tab: string): void {
  const id = runnerWorkspaceId(tab)
  let seq = 0
  let stopped = false
  let heartbeatPending = false
  let chain: Promise<void> = Promise.resolve()
  const enqueue = (n: number, frame: string, append: boolean, join = false, heartbeat = false) => {
    chain = chain.then(async () => {
      if (!stopped) await postFrame(base, token, tab, n, frame, append, join, heartbeat)
      if (heartbeat) heartbeatPending = false
    })
  }
  // Serialize replays, deltas and heartbeats so their sequence numbers all
  // describe the same screen, including when a second viewer joins.
  const snapshot = () => (peekPtyBuffer(tab) ?? '').slice(-MAX_FRAME)
  enqueue(seq, snapshot(), false)
  const unsub = executor.subscribe(id, Number.MAX_SAFE_INTEGER, (event) => {
    if (event.kind === 'output' && event.data) enqueue(++seq, event.data, true)
  })
  const pulse = setInterval(() => {
    if (heartbeatPending) return
    heartbeatPending = true
    enqueue(seq, '', false, false, true)
  }, TERMINAL_STREAM_HEARTBEAT_MS)
  pulse.unref?.()
  streams.set(key(tab), {
    replay: () => enqueue(seq, snapshot(), false, true),
    stop: () => {
      stopped = true
      clearInterval(pulse)
      unsub()
    },
  })
}

export function stopPeek(tab: string): void {
  if (isHomeTab(tab)) {
    homeAwaited = false
    setHomeViewed(false)
  }
  stopTranscript(tab)
  const s = streams.get(key(tab))
  if (!s) return
  s.stop()
  streams.delete(key(tab))
}

/** Clear every stream — called on app shutdown / token loss. */
export function stopAllPeek(): void {
  stopAllTranscripts()
  homeAwaited = false
  setHomeViewed(false)
  for (const s of streams.values()) s.stop()
  streams.clear()
}
