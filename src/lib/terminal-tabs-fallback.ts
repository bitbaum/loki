/**
 * What the terminal page lists while the server is slow to say which sessions
 * are open.
 *
 * Owner, 2026-12-02: /terminal timed out twice under server memory pressure,
 * and the page sat on "Loading sessions…" because the list's one request
 * never answered (usePoll waited on it forever). Now that request gives up
 * after a few seconds and is tried again on schedule, and in the meantime the
 * page lists the sessions it last saw, from this tab's sessionStorage, so the
 * session you were in opens at once. With nothing kept and nothing answered,
 * it says that it is retrying instead of claiming nothing is running.
 *
 * Pure (scripts/test/terminal-tabs-fallback.ts); the storage is the hook's.
 */
export type SessionListInput = {
  /** The server's last answer, if any (kept by usePoll across later errors). */
  live: string[] | null;
  /** The list this browser tab kept from an earlier answer. */
  cached: string[] | null;
  /** usePoll's first-request flag. */
  loading: boolean;
  /** The newest request failed or timed out. */
  error: boolean;
};

export type SessionList = {
  tabs: string[];
  loading: boolean;
  /** No answer yet and nothing kept, and the last try failed: retrying. */
  unreachable: boolean;
};

export function sessionList({ live, cached, loading, error }: SessionListInput): SessionList {
  if (live) return { tabs: live, loading: false, unreachable: false };
  if (cached && cached.length > 0) return { tabs: cached, loading: false, unreachable: false };
  return { tabs: [], loading: loading && !error, unreachable: error };
}

/** One request for the list may take this long before it is retried. */
export const SESSION_LIST_TIMEOUT_MS = 8000;

export const sessionListKey = (channel: string) => `loki:terminal-tabs:${channel}`;

export function parseKeptList(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) && v.every((t) => typeof t === "string") ? v : null;
  } catch {
    return null;
  }
}
