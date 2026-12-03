// Client-side helpers for connecting to the Loki event bridge.
//
// The bridge URL is configured via NEXT_PUBLIC_LOKI_BRIDGE_URL. When
// it's set, we open one EventSource per browser session and route incoming
// change events through a typed dispatch. When it's NOT set (local dev,
// preview deploys without the bridge), all the SSE-aware code degrades to
// the legacy polling path — no feature flag, no special cases. The hook
// just returns "I have no live stream" and existing 30-second polling
// keeps working.

import { useEffect, useRef, useState } from "react";
import { BRIDGE_URL } from "@/config/brand";
import type { ChangeEvent } from "./event-stream-types";

/** Re-export under the legacy name to avoid breaking existing call sites
 *  that import { BridgeChangeEvent }. The canonical type lives in
 *  event-stream-types.ts and is shared with the desktop subscriber. */
export type BridgeChangeEvent = ChangeEvent;

// Bridge connection lifecycle. The "disabled" mode that existed when the
// bridge URL came from env-only is gone — brand.ts now guarantees a URL,
// so the only states are connecting / connected / reconnecting / no-token.
export type EventStreamState =
  | { mode: "connecting" }
  | { mode: "connected"; serverTime: number }
  | { mode: "reconnecting"; lastError: string | null }
  | { mode: "no-token" }; // user not signed in, so no stream ticket

/**
 * Open a long-lived SSE connection to the bridge for the duration of the
 * component's lifetime. Calls `onChange` for every relevant ChangeEvent.
 *
 * Returns the current connection state for the caller to show a small
 * indicator if it wants to ("live"/"reconnecting"/etc).
 *
 * Auth is a short-lived SSE ticket from /api/event-stream-token (minted from
 * the session cookie). No agent token (ck_*) ever reaches client code or a URL.
 */
export function useEventStream(opts: {
  /** Fired for every change event the bridge sends for this user. */
  onChange: (event: BridgeChangeEvent) => void;
}): EventStreamState {
  const { onChange } = opts;
  const [state, setState] = useState<EventStreamState>({ mode: "connecting" });

  // Keep the latest onChange in a ref so we don't tear down the EventSource
  // every time the parent component re-renders with a new closure.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    // Pin the bridge URL for the inner async closures. brand.ts guarantees
    // a non-null value; env override is just for local dev.
    const sseBase: string = bridgeUrl();

    let es: EventSource | null = null;
    let cancelled = false;
    let lastEventId = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let backoffMs = 1_000;

    function scheduleReconnect() {
      if (cancelled || retryTimer) return;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        backoffMs = Math.min(backoffMs * 2, 30_000);
        void connect();
      }, backoffMs);
    }

    async function connect() {
      // Ask the server for a short-lived, SSE-only ticket (sst_*, ~5 minutes,
      // stored hashed). It is not an agent token and is useless anywhere but
      // the bridge. EventSource's own auto-reconnect would replay the same URL
      // after the ticket has expired, so every reconnect closes the stream and
      // mints a fresh ticket here instead.
      let ticket: string | null = null;
      try {
        const resp = await fetch("/api/event-stream-token", {
          credentials: "include",
          cache: "no-store",
        });
        if (resp.ok) {
          const body = (await resp.json()) as { ticket?: string };
          ticket = body.ticket ?? null;
        } else if (resp.status === 401) {
          if (!cancelled) setState({ mode: "no-token" });
          return; // signed out: nothing to retry
        }
      } catch {
        // Network blip or endpoint not deployed: retry below.
      }
      if (cancelled) return;
      if (!ticket) {
        setState({ mode: "reconnecting", lastError: "no stream ticket" });
        scheduleReconnect();
        return;
      }

      const sseUrl = new URL(sseBase);
      sseUrl.searchParams.set("ticket", ticket);
      // A fresh EventSource does not send Last-Event-ID on its own, so carry
      // the last id we saw as a query param; the bridge replays from there.
      if (lastEventId > 0) sseUrl.searchParams.set("last_event_id", String(lastEventId));

      const source = new EventSource(sseUrl.toString(), { withCredentials: false });
      es = source;

      source.addEventListener("hello", (msg) => {
        if (cancelled) return;
        backoffMs = 1_000;
        try {
          const body = JSON.parse((msg as MessageEvent).data) as { serverTime: number };
          setState({ mode: "connected", serverTime: body.serverTime });
        } catch {
          setState({ mode: "connected", serverTime: Date.now() });
        }
      });

      source.addEventListener("change", (msg) => {
        if (cancelled) return;
        const evt = msg as MessageEvent;
        if (evt.lastEventId) {
          const id = parseInt(evt.lastEventId, 10);
          if (Number.isFinite(id)) lastEventId = id;
        }
        try {
          const payload = JSON.parse(evt.data) as BridgeChangeEvent;
          onChangeRef.current(payload);
        } catch {
          // Malformed payload: skip; not actionable client-side.
        }
      });

      source.onerror = () => {
        if (cancelled) return;
        setState({ mode: "reconnecting", lastError: "stream interrupted" });
        // Drop this stream and reopen with a new ticket (with backoff).
        source.close();
        if (es === source) es = null;
        scheduleReconnect();
      };
    }

    void connect();

    return () => {
      cancelled = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (es) {
        es.close();
        es = null;
      }
    };
    // Effect runs once per mount. The bridge URL is stable for the lifetime
    // of the session (resolved from build-time env + brand constant).
  }, []);

  return state;
}

/** Resolve the bridge SSE URL. Env override first (for dev pointing at a
 *  local bridge); otherwise the canonical BRIDGE_URL from brand.ts. Memoized
 *  via the module-level binding so we don't re-read process.env on every
 *  render. Always returns a non-empty string — brand.ts guarantees the
 *  production fallback. */
let cachedUrl: string | undefined;
function bridgeUrl(): string {
  if (cachedUrl !== undefined) return cachedUrl;
  const override = (process.env.NEXT_PUBLIC_LOKI_BRIDGE_URL ?? "").trim();
  cachedUrl = override.length > 0 ? override : BRIDGE_URL;
  return cachedUrl;
}
