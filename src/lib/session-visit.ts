/**
 * When a person last looked at a session, kept in their browser: what "while
 * you were away" is counted from (R68). Pure but for the store it is given.
 */

/** Away for less than this is not a visit that ended. */
export const VISIT_GAP_MS = 10 * 60_000;

type Seen = { seen: number; since: number | null };
type Store = Pick<Storage, "getItem" | "setItem">;
const seenKey = (session: string) => `loki:session-seen:${session}`;

function readSeen(store: Store, session: string): Seen | null {
  try {
    const v = JSON.parse(store.getItem(seenKey(session)) ?? "null") as Partial<Seen> | null;
    return v && typeof v.seen === "number"
      ? { seen: v.seen, since: typeof v.since === "number" ? v.since : null }
      : null;
  } catch {
    return null;
  }
}

/** The session is on the screen now. After a gap, the visit before it is what counts. */
export function markSessionSeen(store: Store, session: string, now: number): void {
  const was = readSeen(store, session);
  const since = was && now - was.seen >= VISIT_GAP_MS ? was.seen : (was?.since ?? null);
  try {
    store.setItem(seenKey(session), JSON.stringify({ seen: now, since } satisfies Seen));
  } catch {
    // A browser that keeps nothing: the answer covers the last day.
  }
}

/** When the visit before this one ended, epoch ms; null when not known. */
export function lastVisitEnd(store: Store, session: string): number | null {
  return readSeen(store, session)?.since ?? null;
}
