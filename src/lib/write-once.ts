/**
 * One write, once (R145). When a connection drops before the answer comes, the
 * browser sends the same keys again; the first try may have arrived, and a
 * prompt was then typed twice. Each write carries an id, and the server types
 * an id it has already taken no second time. In this process's memory: the
 * second try follows the first within seconds.
 */
const KEEP_MS = 60_000;
const MAX = 5_000;

export type WriteOnce = {
  /** True the first time this write is seen; false when it was taken already. */
  take: (key: string, now?: number) => boolean;
  /** The write failed here, so sending it again must be allowed. */
  release: (key: string) => void;
};

export function createWriteOnce(keepMs = KEEP_MS, max = MAX): WriteOnce {
  // Insertion order is age order, so the oldest are at the front.
  const taken = new Map<string, number>();
  return {
    take(key, now = Date.now()) {
      for (const [old, at] of taken) {
        if (now - at < keepMs && taken.size < max) break;
        taken.delete(old);
      }
      if (taken.has(key)) return false;
      taken.set(key, now);
      return true;
    },
    release: (key) => void taken.delete(key),
  };
}

/** An id for one write. randomUUID exists only on https and localhost. */
export const writeId = (): string =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
