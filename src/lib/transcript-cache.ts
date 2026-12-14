/**
 * The last conversation the terminal page received for a session, so Chat
 * opens on it at once instead of on "Reconnecting to the session…".
 *
 * Owner, 2026-12-02: Chat sat ~10 s on "Reconnecting to the session" while
 * the server was short of memory; the conversation it had shown a minute
 * earlier was gone. Now the page keeps the newest items per session (in
 * memory, and in this tab's sessionStorage so a reload has them too), shows
 * them immediately, and the live stream replaces them the moment it answers —
 * every viewer's first frame is a full snapshot (`reset`).
 *
 * A cached conversation is said to be one: it never counts as live, so it
 * never decides the session's state (lib/session-primary-action reads only a
 * connected transcript).
 */
import type { TranscriptItem } from "./claude-transcript";

export type CachedTranscript = { items: TranscriptItem[]; sessionId: string | null };

/** Enough for the screen a person scrolls back through; a long session's
 *  whole log would make every frame a large sessionStorage write. */
export const TRANSCRIPT_CACHE_ITEMS = 80;
const PREFIX = "loki:transcript:";
const memory = new Map<string, CachedTranscript>();

export function cachedTranscript(key: string): CachedTranscript | null {
  const hit = memory.get(key);
  if (hit) return hit;
  try {
    const raw = window.sessionStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedTranscript;
    if (!Array.isArray(parsed.items)) return null;
    memory.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function rememberTranscript(key: string, value: CachedTranscript): void {
  const kept = { items: value.items.slice(-TRANSCRIPT_CACHE_ITEMS), sessionId: value.sessionId };
  memory.set(key, kept);
  try {
    window.sessionStorage.setItem(PREFIX + key, JSON.stringify(kept));
  } catch {
    /* full or unavailable: memory still has it for this page */
  }
}

/**
 * How long to wait before reopening a dropped stream: quick at first (a
 * blip, a deploy), backing off under a server that keeps refusing, never
 * longer than a few seconds — the browser's own retry is ~3 s from the first
 * failure and gives up entirely on an HTTP error.
 */
export function reconnectDelayMs(attempt: number): number {
  return Math.min(250 * 2 ** Math.max(0, attempt), 4000);
}
