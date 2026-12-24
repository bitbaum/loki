/**
 * Terminal transport — the SSOT seam between the ONE xterm view (TerminalView)
 * and the two substrates it can drive. "Same xterm view, two substrates" made
 * literal: the component owns rendering, input buffering, fit/resize and chrome;
 * the transport owns I/O (which endpoints, which message shapes, which stream
 * protocol). Add a third substrate (e.g. a SandboxExecutor over WebSocket) by
 * writing a third factory — the view never changes.
 */
import type { AgentEvent, AgentLifecycle } from "@/lib/agent-execution/types";
import type { BuilderChannel } from "@/lib/event-stream-types";
import { postJson } from "@/lib/api/fetch";
import { writeId } from "@/lib/write-once";
import { stripTerminalReports } from "@/lib/terminal-reports";
import {
  TERMINAL_STREAM_FIRST_FRAME_MS,
  TERMINAL_STREAM_RETRY_MS,
  TERMINAL_STREAM_STALE_MS,
} from "@/lib/terminal-stream-timing";

export interface TerminalStreamHandlers {
  /** Append bytes to the screen (a true byte delta). */
  onOutput: (data: string) => void;
  /** Clear the screen before the next write — full-screen repaint (snapshot mode). */
  onReset: () => void;
  /** Agent lifecycle changed (workspace substrate only emits these). */
  onStatus: (status: AgentLifecycle) => void;
  /** Stream connection state, for the "connecting…/live" indicator. */
  onConnected: (connected: boolean) => void;
  /** Called before each frame: true for the server's remembered copy of the
   *  last screen (shown at once, not yet live), false for a live frame. */
  onCached?: (cached: boolean) => void;
}

export interface TerminalTransport {
  /** Stable identity (the workspace id or tab) — TerminalView keys its connect
   *  effect on this so a re-render with a fresh transport object doesn't tear
   *  down and rebuild the stream. */
  readonly key: string;
  /** xterm needs \n→\r\n conversion for line-oriented snapshot streams; a raw
   *  PTY byte stream already carries \r\n, so it sets this false. */
  readonly convertEol: boolean;
  /** Open the output stream. Returns a cleanup fn. */
  connect: (handlers: TerminalStreamHandlers) => () => void;
  /** Send verbatim keystroke bytes. Awaited by the buffer drain so order holds. */
  sendKey: (data: string) => Promise<void>;
  /** Send a resize. */
  sendResize: (cols: number, rows: number) => void;
}

/**
 * EventSource detects an explicit socket error, but cannot detect a half-open
 * response. Reopen either way and require fresh data before reporting Live.
 */
function connectTerminalStream(
  url: () => string,
  h: TerminalStreamHandlers,
  listen: (
    source: EventSource,
    stream: { healthy: () => void; reconnect: () => void; close: () => void },
  ) => void,
): () => void {
  let source: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout>;
  const close = () => {
    clearTimeout(timer);
    source?.close();
    source = null;
  };
  const open = () => {
    const current = new EventSource(url());
    source = current;
    const reconnect = () => {
      if (source !== current) return;
      close();
      h.onConnected(false);
      timer = setTimeout(open, TERMINAL_STREAM_RETRY_MS);
    };
    const healthy = () => {
      if (source !== current) return;
      clearTimeout(timer);
      timer = setTimeout(reconnect, TERMINAL_STREAM_STALE_MS);
      h.onConnected(true);
    };
    timer = setTimeout(reconnect, TERMINAL_STREAM_FIRST_FRAME_MS);
    current.onerror = reconnect;
    listen(current, { healthy, reconnect, close });
  };
  open();
  return close;
}

/** A write the server refused; `status` 403 on a shell means it locked, and
 *  `code` is the server's reason when it gave one. */
export class SessionInputError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`Session input failed (HTTP ${status})`);
  }
}

/** Input callers must know when a message did not reach the session. */
const post = async (url: string, body: unknown): Promise<void> => {
  let response: Response;
  try {
    response = await postJson(url, body);
  } catch {
    // "no response": usually a connection the browser reused after the server
    // closed it. Once more on a fresh connection. Keys carry an id, so a first
    // try that did arrive is not typed again (lib/write-once). If that fails
    // too, say so in words instead of the browser's "Failed to fetch".
    try {
      response = await postJson(url, body);
    } catch {
      throw new Error("Could not reach Loki — check your connection and try again.");
    }
  }
  if (response.ok) return;
  const refusal = (await response.json().catch(() => null)) as { code?: unknown } | null;
  throw new SessionInputError(
    response.status,
    typeof refusal?.code === "string" ? refusal.code : undefined,
  );
};

/**
 * Loki server-owned PTY (LocalPtyExecutor / SandboxExecutor) — real PTY
 * bytes over /api/workspaces/[id], resumable SSE on /stream. Input/resize POST
 * back to the same id.
 */
export function workspaceTransport(id: string): TerminalTransport {
  const base = `/api/workspaces/${encodeURIComponent(id)}`;
  return {
    key: `ws:${id}`,
    convertEol: false,
    connect: (h) => {
      let lastEventId = "";
      return connectTerminalStream(
        () => `${base}/stream${lastEventId ? `?after=${encodeURIComponent(lastEventId)}` : ""}`,
        h,
        (source, stream) => {
          source.addEventListener("heartbeat", stream.healthy);
          source.onmessage = (msg) => {
            let event: AgentEvent;
            try {
              event = JSON.parse(msg.data) as AgentEvent;
            } catch {
              return;
            }
            lastEventId = msg.lastEventId;
            stream.healthy();
            if (event.kind === "output" && event.data) h.onOutput(event.data);
            else if (event.kind === "status" && event.status) h.onStatus(event.status);
            else if (event.kind === "exit") h.onStatus("exited");
          };
        },
      );
    },
    sendKey: (data) => post(base, { action: "input", data, id: writeId() }),
    sendResize: (cols, rows) => void post(base, { action: "resize", cols, rows }).catch(() => {}),
  };
}

/**
 * Loki Desktop machine PTY, viewed via the peek stream — raw-PTY bytes when the
 * agent runs in a Loki-owned PTY (append frames), snapshots otherwise
 * (reset+repaint frames). Keys ride the rawkey fast lane
 * (/api/control/tab-inject-raw → bridge → runner PTY), and only keys: what
 * the view does by itself (fitting the screen, xterm answering a program's
 * question or reporting focus) never goes there. The size is told to the
 * stream being watched (/api/control/peek-stream).
 */
export function runnerTransport(
  tab: string,
  channel?: BuilderChannel,
  /** A plain shell passes these. `onLocked`: the server said the shell is
   *  locked (the stream ended on idle, a keystroke was refused, the stream
   *  could not open); the screen re-asks the server and shows the PIN form if
   *  so. `onKeyResult`: how the last keystroke went, so the screen can say
   *  why it was refused (409 and the server's code) and stop saying it once
   *  one is taken (null). */
  shell?: { onLocked: () => void; onKeyResult?: (refusal: string | null) => void },
): TerminalTransport {
  const ch = channel ?? undefined;
  const onLocked = shell?.onLocked;
  const onKeyResult = shell?.onKeyResult;
  const guarded = async (send: () => Promise<void>) => {
    try {
      await send();
      onKeyResult?.(null);
    } catch (e) {
      if (onLocked && e instanceof SessionInputError && e.status === 403) onLocked();
      if (onKeyResult && e instanceof SessionInputError && e.status === 409 && e.code) {
        onKeyResult(e.code);
      }
      throw e;
    }
  };
  return {
    key: `runner:${channel ?? "any"}:${tab}`,
    // Off: every frame of this stream is the PTY's own bytes (the live
    // deltas, the replay when a window opens, the server's remembered
    // screen), and there a bare line feed means "down one row, same column".
    // Turning each into "start of the next line" moved the cursor to column
    // 0 behind a full-screen tool's back and garbled its drawing (G, 11 Dec
    // 2026). The one line of text the machine writes itself carries its own
    // carriage returns.
    convertEol: false,
    connect: (h) => {
      const params = new URLSearchParams({ tab });
      if (ch) params.set("channel", ch);
      return connectTerminalStream(
        () => `/api/control/peek-stream?${params.toString()}`,
        h,
        (source, stream) => {
          let lastSeq: number | null = null;
          source.addEventListener("heartbeat", (event: MessageEvent) => {
            if (lastSeq === null) return;
            let seq: unknown;
            try {
              seq = JSON.parse(event.data).seq;
            } catch {
              return;
            }
            if (seq !== lastSeq) stream.reconnect();
            else stream.healthy();
          });
          source.addEventListener("frame", (e: MessageEvent) => {
            let data: { frame: string; append?: boolean; cached?: boolean; seq: number };
            try {
              data = JSON.parse(e.data) as typeof data;
            } catch {
              return;
            }
            const { append, cached, frame, seq } = data;
            if (typeof frame !== "string" || !Number.isSafeInteger(seq)) return;
            if (!cached) {
              if (append && lastSeq !== null && seq !== lastSeq + 1) {
                stream.reconnect();
                return;
              }
              lastSeq = seq;
              stream.healthy();
            }
            h.onCached?.(cached === true);
            if (!append) h.onReset();
            h.onOutput(frame);
          });
          source.addEventListener("locked", () => {
            h.onConnected(false);
            stream.close();
            onLocked?.();
          });
          if (onLocked) source.addEventListener("error", onLocked);
        },
      );
    },
    sendKey: async (data) => {
      const keys = stripTerminalReports(data);
      if (!keys) return;
      await guarded(() =>
        post("/api/control/tab-inject-raw", {
          kind: "key",
          tab,
          data: keys,
          id: writeId(),
          ...(ch ? { channel: ch } : {}),
        }),
      );
    },
    sendResize: (cols, rows) =>
      void post("/api/control/peek-stream", {
        tab,
        cols,
        rows,
        ...(ch ? { channel: ch } : {}),
      }).catch(() => {}),
  };
}
