import { getHeapStatistics } from "node:v8";

/**
 * Once a minute, a warn line when the JavaScript heap is above 75% of its
 * limit, so the next out-of-memory abort shows its ramp in the journal
 * instead of arriving from nowhere (13-15 Dec 2026: 52 heap-limit aborts of
 * loki-app, each with nothing before the FATAL line).
 *
 * Below the threshold it says nothing. Started once per process from
 * instrumentation.ts; the timer is unref'd so it never holds a process open.
 */
export const HEAP_WARN_RATIO = 0.75;
export const HEAP_WATCH_MS = 60_000;

type HeapStats = { used_heap_size: number; heap_size_limit: number };

const MB = 1024 * 1024;

/** The warn line for these numbers, or null below the threshold. */
export function heapWarning(stats: HeapStats, rssBytes?: number): string | null {
  if (!(stats.heap_size_limit > 0)) return null;
  const ratio = stats.used_heap_size / stats.heap_size_limit;
  if (ratio <= HEAP_WARN_RATIO) return null;
  const used = Math.round(stats.used_heap_size / MB);
  const limit = Math.round(stats.heap_size_limit / MB);
  const rss = rssBytes === undefined ? "" : `, rss ${Math.round(rssBytes / MB)} MB`;
  return `[heap] used ${used} MB of ${limit} MB limit (${Math.round(ratio * 100)}%)${rss}`;
}

const STARTED = Symbol.for("loki.heapWatch");

export function startHeapWatch(
  deps: {
    read?: () => HeapStats;
    rss?: () => number;
    warn?: (line: string) => void;
    everyMs?: number;
  } = {},
): () => void {
  const g = globalThis as { [STARTED]?: () => void };
  if (g[STARTED]) return g[STARTED];
  const read = deps.read ?? getHeapStatistics;
  const rss = deps.rss ?? (() => process.memoryUsage.rss());
  const warn = deps.warn ?? ((line: string) => console.warn(line));
  const timer = setInterval(() => {
    try {
      const line = heapWarning(read(), rss());
      if (line) warn(line);
    } catch {
      // A diagnostic never takes the process down.
    }
  }, deps.everyMs ?? HEAP_WATCH_MS);
  timer.unref?.();
  const stop = () => {
    clearInterval(timer);
    delete g[STARTED];
  };
  g[STARTED] = stop;
  return stop;
}
