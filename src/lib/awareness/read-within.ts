/**
 * A slow reading, waited for only so long.
 *
 * In time: the fresh value. Too slow: what the last reading of the same thing
 * said (it carries its own read time), or null when there is none yet. The
 * slow reading goes on and is kept for the next question, and a second
 * question joins it instead of starting another.
 */
const KEPT_MAX = 500;
const kept = new Map<string, unknown>();
const reading = new Map<string, Promise<unknown>>();

export async function readWithin<T>(
  key: string,
  waitMs: number,
  read: () => Promise<T>,
): Promise<T | null> {
  let running = reading.get(key) as Promise<T | null> | undefined;
  if (!running) {
    running = read()
      .then((value) => {
        kept.delete(key);
        kept.set(key, value);
        // Oldest first: a Map keeps the order things were put in.
        for (const old of kept.keys()) {
          if (kept.size <= KEPT_MAX) break;
          kept.delete(old);
        }
        return value;
      })
      .catch(() => null)
      .finally(() => reading.delete(key));
    reading.set(key, running);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs);
  });
  const value = await Promise.race([running, late]);
  clearTimeout(timer);
  return value ?? (kept.get(key) as T | undefined) ?? null;
}
