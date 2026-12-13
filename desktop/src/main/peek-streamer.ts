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
import { isPersonTab } from '@/lib/home-terminal'
import { isPtyBacked, peekPtyBuffer, runnerWorkspaceId } from './pty-runtime'
import { startTranscript, stopAllTranscripts, stopTranscript } from './transcript-streamer'

const MAX_FRAME = 256_000    // matches the cloud route's cap

/** `live`: a real stream of the PTY's bytes; false for the placeholder of a tab with no PTY yet. */
type Stream = { stop: () => void; live: boolean }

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
): Promise<void> {
  const channel = runnerChannel()
  await fetch(`${base}/api/control/peek-frame`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tab,
      seq,
      frame,
      append,
      ...(join ? { join: true } : {}),
      ...(channel ? { channel } : {}),
    }),
  }).catch(() => { /* transient — drop this delta; the stream self-heals */ })
}

export function startPeek(base: string, token: string, tab: string): void {
  // The conversation view rides the same viewer lifecycle as the terminal:
  // every peek_start re-sends its snapshot, peek_stop ends both.
  // A shell has no conversation to read.
  if (!isPersonTab(tab)) startTranscript(base, token, tab)
  const running = streams.get(key(tab))
  if (running?.live) {
    // Another window opened on a tab that is already streamed. The stream
    // stays as it is: restarting it sent every open window a reset, so
    // opening the session on a phone wiped the scrollback on the computer
    // (G, 11 Dec 2026). The new window gets the screen in a frame marked
    // `join`, which windows that are already live do not take.
    const snapshot = peekPtyBuffer(tab);
    if (snapshot !== null) {
      void postFrame(base, token, tab, 0, snapshot.slice(-MAX_FRAME), false, true)
    }
    return
  }
  // A placeholder from before the AI tool started: replace it with the real stream.
  if (running && isPtyBacked(tab)) {
    running.stop()
    streams.delete(key(tab))
  } else if (running) {
    // Still no AI tool in this tab: say so to the window that just opened.
    void postFrame(base, token, tab, 0, NO_AGENT(tab), true, true)
    return
  }
  if (isPtyBacked(tab)) {
    startPtyStream(base, token, tab)
  } else {
    // No owned PTY for this tab. Do NOT run a synchronous zellij dump-screen
    // peek — it blocks the event loop and wedges the poller (see header). Send
    // one async info frame and register a no-op stream so repeated peek_starts
    // don't pile up. peek_start still acks instantly.
    void postFrame(base, token, tab, 0, NO_AGENT(tab), true)
    streams.set(key(tab), { stop: () => {}, live: false })
  }
}

/** True byte stream from the owned PTY. Replays the retained buffer as one
 *  initial frame (so the viewer sees current state), then streams live deltas. */
function startPtyStream(base: string, token: string, tab: string): void {
  const id = runnerWorkspaceId(tab)
  let seq = 0
  // Serialize POSTs so byte deltas arrive in generation order — out-of-order
  // appends would corrupt the viewer's terminal. Each frame chains on the prev.
  let chain: Promise<void> = Promise.resolve()
  const enqueue = (frame: string, append: boolean): void => {
    const n = seq++
    chain = chain.then(() => postFrame(base, token, tab, n, frame, append))
  }
  // executor.subscribe replays the buffer synchronously first (pure in-memory,
  // no I/O); coalesce that into ONE initial frame (keep the tail if it exceeds
  // the cap), then stream live output deltas individually.
  let initial = ''
  let replaying = true
  const unsub = executor.subscribe(id, 0, (e) => {
    if (e.kind !== 'output' || !e.data) return
    if (replaying) { initial += e.data; return }
    enqueue(e.data, true)
  })
  replaying = false
  if (initial) enqueue(initial.length > MAX_FRAME ? initial.slice(initial.length - MAX_FRAME) : initial, false)
  streams.set(key(tab), { stop: unsub, live: true })
}

export function stopPeek(tab: string): void {
  stopTranscript(tab)
  const s = streams.get(key(tab))
  if (!s) return
  s.stop()
  streams.delete(key(tab))
}

/** Clear every stream — called on app shutdown / token loss. */
export function stopAllPeek(): void {
  stopAllTranscripts()
  for (const s of streams.values()) s.stop()
  streams.clear()
}
