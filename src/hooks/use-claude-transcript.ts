"use client";

import { useEffect, useState } from "react";
import { mergeTranscriptItems, type TranscriptItem } from "@/lib/claude-transcript";
import { cachedTranscript, reconnectDelayMs, rememberTranscript } from "@/lib/transcript-cache";
import type { TranscriptFrame } from "@/lib/sse-bus";

export type ClaudeTranscriptState = {
  items: TranscriptItem[];
  /** The SSE is open (not: Claude is running). */
  connected: boolean;
  /** At least one frame arrived — distinguishes "empty session" from "no data". */
  received: boolean;
  /** Claude's session id; null when the runner has the tab but Claude has
   *  written no log yet (it says so once, with an empty frame). */
  sessionId: string | null;
};

const EMPTY: ClaudeTranscriptState = {
  items: [],
  connected: false,
  received: false,
  sessionId: null,
};

/**
 * The live Claude Code conversation for a session tab
 * (/api/control/transcript-stream). A `reset` frame replaces the list (a new
 * session, or the snapshot every viewer gets on joining); anything else
 * upserts by id, so a tool row turns from running to done in place.
 *
 * `tab: null` opens nothing. The terminal page holds ONE of these for the
 * attached session and hands it to every view (the conversation, the model
 * chip, the primary button), so switching Chat ↔ Terminal no longer closes
 * one stream and opens another. A new tab starts from its own last known
 * conversation (lib/transcript-cache) or from empty: the previous tab's
 * conversation is never shown under the next tab's name.
 */
export function useClaudeTranscript(
  tab: string | null,
  channel?: "cloud" | "local",
): ClaudeTranscriptState {
  const key = tab ? `${channel ?? ""}:${tab}` : null;
  const [state, setState] = useState<ClaudeTranscriptState & { key: string | null }>(() =>
    startFrom(key),
  );

  useEffect(() => {
    if (!tab) return;
    const qs = new URLSearchParams({ tab, ...(channel ? { channel } : {}) });
    const own = `${channel ?? ""}:${tab}`;
    // Every update starts from this tab's own state: a frame for a tab that
    // is no longer the one shown resets rather than merges into it. A tab
    // this page has seen before starts from its last conversation (cached,
    // not live) instead of from nothing.
    const mine = (s: ClaudeTranscriptState & { key: string | null }) =>
      s.key === own ? s : startFrom(own);
    let es: EventSource | null = null;
    let attempt = 0;
    let retry = 0;
    let closed = false;

    // The stream is reopened by this hook, quickly, rather than left to the
    // browser: EventSource waits ~3 s per try and stops for good on an HTTP
    // error (a 502 while the server restarts), which left Chat on
    // "Reconnecting" with nothing under it.
    const open = () => {
      if (closed) return;
      es = new EventSource(`/api/control/transcript-stream?${qs}`);
      es.addEventListener("ready", () => {
        attempt = 0;
        setState((s) => ({ ...mine(s), connected: true }));
      });
      es.addEventListener("transcript", (e) => {
        try {
          const frame = JSON.parse((e as MessageEvent).data) as TranscriptFrame;
          setState((prev) => {
            const s = mine(prev);
            const next = {
              key: own,
              connected: true,
              received: true,
              sessionId: frame.sessionId ?? (frame.reset ? null : s.sessionId),
              items: frame.reset ? frame.items : mergeTranscriptItems(s.items, frame.items),
            };
            rememberTranscript(own, next);
            return next;
          });
        } catch {
          /* a malformed frame is skipped; the next snapshot heals the view */
        }
      });
      es.onerror = () => {
        setState((s) => ({ ...mine(s), connected: false }));
        es?.close();
        window.clearTimeout(retry);
        retry = window.setTimeout(open, reconnectDelayMs(attempt++));
      };
    };
    // Back on the page (a phone unlocked, a tab refocused): try now, not at
    // the end of a backoff that ran while nobody looked.
    const onVisible = () => {
      if (document.visibilityState !== "visible" || es?.readyState === EventSource.OPEN) return;
      es?.close();
      window.clearTimeout(retry);
      attempt = 0;
      open();
    };
    open();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      closed = true;
      window.clearTimeout(retry);
      document.removeEventListener("visibilitychange", onVisible);
      es?.close();
    };
  }, [tab, channel]);

  if (state.key !== key) return withoutKey(startFrom(key));
  return withoutKey(state);
}

/** A tab's starting point: its last conversation if this page kept one
 *  (shown at once, marked not connected), else nothing. */
function startFrom(key: string | null): ClaudeTranscriptState & { key: string | null } {
  const cached = key ? cachedTranscript(key) : null;
  return cached
    ? { items: cached.items, sessionId: cached.sessionId, connected: false, received: true, key }
    : { ...EMPTY, key };
}

function withoutKey(s: ClaudeTranscriptState): ClaudeTranscriptState {
  return { items: s.items, connected: s.connected, received: s.received, sessionId: s.sessionId };
}
