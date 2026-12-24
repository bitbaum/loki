/**
 * One answer for everyone who asks at nearly the same moment. The Inbox's list
 * is a dozen queries, and the sidebar, the bell, the brief and the list itself
 * each asked for it on their own clock. A read in flight is shared, an answer is
 * kept for `ttlMs`, and `fresh` asks again (a decision was just made).
 *
 * `keep` decides whether an answer may be kept: one that is missing a part is
 * given to who asked and read again for the next.
 *
 * In memory, per process, and bounded: the oldest key goes first.
 */
export function sharedRead<T>(opts: {
  ttlMs: number;
  maxKeys: number;
  keep?: (value: T) => boolean;
  now?: () => number;
}) {
  type Entry = { answer: Promise<T>; until: number };
  const now = opts.now ?? Date.now;
  const entries = new Map<string, Entry>();

  return function read(key: string, load: () => Promise<T>, fresh = false): Promise<T> {
    const held = entries.get(key);
    if (held && !fresh && now() < held.until) return held.answer;

    // In flight: held until it settles, then for the time it is good for.
    const entry: Entry = { answer: load(), until: Number.POSITIVE_INFINITY };
    entries.delete(key);
    entries.set(key, entry);
    while (entries.size > opts.maxKeys) entries.delete(entries.keys().next().value!);

    const drop = () => {
      // Only its own: a newer read may have taken the place.
      if (entries.get(key) === entry) entries.delete(key);
    };
    entry.answer.then((value) => {
      if (opts.keep && !opts.keep(value)) drop();
      else entry.until = now() + opts.ttlMs;
    }, drop);
    return entry.answer;
  };
}
