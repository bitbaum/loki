/**
 * A value that is expensive to compute and the same for every caller: compute
 * it once, share it, keep it a while.
 *
 *   - single flight: while a load runs, every caller awaits THAT load, so a
 *     burst of N requests costs one computation, not N;
 *   - fresh for `ttlMs`: answered from memory, no load at all;
 *   - after that, for `staleMs` more, the last value is answered at once while
 *     one refresh runs behind it (a failed refresh keeps the last value);
 *   - older than that, or never loaded, the caller waits for the load.
 *
 * A value `keep` refuses (an empty answer, say) is shared with the callers of
 * that load but not remembered. A rejected load is shared the same way and
 * not remembered either.
 *
 * Why it exists: /api/fleet/map ran the whole register join per request, and
 * bursts of 2-4 requests per 100 ms from the box itself ran it hundreds of
 * times at once until loki-app ran out of heap (13-15 Dec 2026).
 */
export type CachedFlight<T> = {
  /** The shared value: fresh, stale while one refresh runs, or the one load. */
  get(): Promise<T>;
  /** True when get() would answer from memory without waiting for a load. */
  hasAnswer(): boolean;
  /** Forget the remembered value (tests, and an owner's explicit change). */
  reset(): void;
};

export function cachedFlight<T>(
  load: () => Promise<T>,
  opts: {
    ttlMs: number;
    staleMs?: number;
    keep?: (value: T) => boolean;
    now?: () => number;
    onRefreshError?: (err: unknown) => void;
  },
): CachedFlight<T> {
  const now = opts.now ?? Date.now;
  const staleMs = opts.staleMs ?? 0;
  const keep = opts.keep ?? (() => true);
  let held: { value: T; at: number } | null = null;
  let pending: Promise<T> | null = null;
  // A reset while a load runs must not let that load write an old value back.
  let generation = 0;

  function start(): Promise<T> {
    if (pending) return pending;
    const gen = generation;
    const run = Promise.resolve()
      .then(load)
      .then((value) => {
        if (gen === generation && keep(value)) held = { value, at: now() };
        return value;
      })
      .finally(() => {
        if (pending === run) pending = null;
      });
    pending = run;
    return run;
  }

  function age(): number | null {
    return held ? now() - held.at : null;
  }

  return {
    get() {
      const a = age();
      if (held && a !== null && a < opts.ttlMs) return Promise.resolve(held.value);
      if (held && a !== null && a < opts.ttlMs + staleMs) {
        const stale = held.value;
        start().catch((err) => opts.onRefreshError?.(err));
        return Promise.resolve(stale);
      }
      return start();
    },
    hasAnswer() {
      const a = age();
      return a !== null && a < opts.ttlMs + staleMs;
    },
    reset() {
      held = null;
      pending = null;
      generation += 1;
    },
  };
}

/**
 * At most `limit` callers inside at once. `tryEnter` answers a release
 * function, or null when the limit is reached: the caller turns that away
 * (503 with Retry-After) instead of piling up behind the others.
 */
export type ConcurrencyGate = {
  tryEnter(): (() => void) | null;
  active(): number;
};

export function concurrencyGate(limit: number): ConcurrencyGate {
  let inside = 0;
  return {
    tryEnter() {
      if (inside >= limit) return null;
      inside += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        inside -= 1;
      };
    },
    active: () => inside,
  };
}
