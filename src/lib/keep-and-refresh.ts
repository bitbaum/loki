/**
 * A slow reading, kept: the last one is answered at once and read again behind
 * it when it is older than `freshMs`; past `keepMs` the caller waits for a new
 * one. Two callers at the same moment share one read, and a read that failed
 * (null, or thrown) never replaces one that worked. In this process only.
 */
export function keepAndRefresh<T>(opts: {
  freshMs: number;
  keepMs: number;
  /** Kept readings; the oldest goes first. */
  max: number;
  now?: () => number;
}): (key: string, read: () => Promise<T | null>) => Promise<T | null> {
  const now = opts.now ?? Date.now;
  const kept = new Map<string, { at: number; value: T }>();
  const reading = new Map<string, Promise<T | null>>();

  const readAgain = (key: string, read: () => Promise<T | null>) => {
    const running = reading.get(key);
    if (running) return running;
    const next = read()
      .then((value) => {
        if (value !== null) {
          kept.delete(key);
          kept.set(key, { at: now(), value });
          for (const oldest of kept.keys()) {
            if (kept.size <= opts.max) break;
            kept.delete(oldest);
          }
        }
        return value;
      })
      .finally(() => reading.delete(key));
    reading.set(key, next);
    return next;
  };

  return async (key, read) => {
    const had = kept.get(key);
    const age = had ? now() - had.at : Infinity;
    if (!had || age > opts.keepMs) return readAgain(key, read);
    if (age > opts.freshMs) void readAgain(key, read).catch(() => null);
    return had.value;
  };
}
