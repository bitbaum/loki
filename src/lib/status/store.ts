/**
 * The one cache behind the status hook (redesign PRD R1, the data contract):
 * every screen that shows a machine, an AI tool or a session reads the same
 * answer, fetched once, however many of them are on the page.
 *
 *   - asked every 15 seconds while the page is visible, never while hidden;
 *   - a failure backs off (15 s, 30 s, 1 min, 2 min) and keeps the last good
 *     answer on screen, marked stale;
 *   - an answer older than three polls is stale, and a screen says so rather
 *     than show an old state as the present one.
 *
 * The timing rules are pure and tested (scripts/test/status-store.ts); the
 * store itself takes its clock, fetch and timers from the caller.
 */
import type { Status } from "./model";

export const STATUS_POLL_MS = 15_000;
export const STATUS_BACKOFF_MAX_MS = 120_000;
/** Older than this, an answer is shown as old. */
export const STATUS_STALE_MS = 3 * STATUS_POLL_MS;

/** How long to wait before asking again; null means do not ask (hidden). */
export function nextStatusDelay(input: { visible: boolean; failures: number }): number | null {
  if (!input.visible) return null;
  if (input.failures <= 0) return STATUS_POLL_MS;
  return Math.min(STATUS_BACKOFF_MAX_MS, STATUS_POLL_MS * 2 ** Math.min(input.failures, 8));
}

export function statusIsStale(readAt: string | null, now: number): boolean {
  if (!readAt) return false;
  const t = Date.parse(readAt);
  return !Number.isFinite(t) || now - t > STATUS_STALE_MS;
}

export type StatusView = {
  status: Status | null;
  /** True only until the first answer or the first failure. */
  loading: boolean;
  /** The last request failed; `status` is still the last good answer. */
  error: string | null;
  /** The answer on screen is older than three polls. */
  stale: boolean;
};

export type StatusStoreDeps = {
  fetchStatus: () => Promise<Status>;
  now: () => number;
  visible: () => boolean;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
};

export function createStatusStore(deps: StatusStoreDeps) {
  let view: StatusView = { status: null, loading: true, error: null, stale: false };
  const listeners = new Set<() => void>();
  let timer: unknown = null;
  let failures = 0;
  let inFlight = false;
  /** When the last request was sent; null before the first. */
  let askedAt: number | null = null;

  const set = (next: StatusView) => {
    view = next;
    for (const l of listeners) l();
  };

  const schedule = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
    if (listeners.size === 0) return;
    const delay = nextStatusDelay({ visible: deps.visible(), failures });
    if (delay !== null) timer = deps.setTimer(() => void ask(), delay);
  };

  const ask = async () => {
    if (inFlight || listeners.size === 0) return;
    inFlight = true;
    askedAt = deps.now();
    try {
      const status = await deps.fetchStatus();
      failures = 0;
      set({ status, loading: false, error: null, stale: false });
    } catch (e) {
      failures += 1;
      set({
        status: view.status,
        loading: false,
        error: e instanceof Error ? e.message : "Could not read the status",
        stale: statusIsStale(view.status?.readAt ?? null, deps.now()),
      });
    } finally {
      inFlight = false;
      schedule();
    }
  };

  return {
    get: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      // The first reader starts the polling; later ones share it. A reader
      // that comes back within one poll of the last request does not ask
      // again: it waits for the next poll like everyone else. Without this,
      // a page with ONE reader that re-subscribed after every answer (React
      // does, when it is handed a new subscribe function each render) asked
      // again the moment each answer arrived: thousands of requests in
      // minutes, found in the running app on 13 Dec 2026.
      if (listeners.size === 1) {
        const sinceAsked = askedAt === null ? null : deps.now() - askedAt;
        if (sinceAsked === null || sinceAsked >= STATUS_POLL_MS) void ask();
        else if (timer === null && !inFlight) schedule();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && timer !== null) {
          deps.clearTimer(timer);
          timer = null;
        }
      };
    },
    /** The page became visible or hidden. Visible again asks at once. */
    visibilityChanged() {
      if (deps.visible()) {
        if (view.status && statusIsStale(view.status.readAt, deps.now()))
          set({ ...view, stale: true });
        void ask();
      } else schedule();
    },
    /** Ask now (after an action that changes the status). */
    refresh: () => void ask(),
  };
}
