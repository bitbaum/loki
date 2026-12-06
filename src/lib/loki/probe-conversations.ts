/**
 * What Loki's own health checks leave behind, and how to tell it from a
 * person's work.
 *
 * The loop check (scripts/test/loki-loop-e2e.ts) signs in as the real owner
 * and opens real chats, so its threads sat in the owner's rail under "Needs
 * me first" beside the work that did need them (owner's QA, 2026-12-05). The
 * check has to run as the owner — that is the loop it proves — so the rows
 * stay; what a person is shown leaves them out. One marker, written by the
 * check and read here, so the two cannot drift.
 *
 * Pure: imported by the queries that shape a person's lists and by the check
 * itself.
 */

/** What the loop check puts in front of every title and prompt it writes. */
export const PROBE_MARKER = "[e2e-probe]";

/**
 * Every marker a check has ever written. "[loki-e2e]" was the marker until
 * 2026-11-12 and its threads are still in the table.
 */
export const PROBE_MARKERS: readonly string[] = [PROBE_MARKER, "[loki-e2e]"];

/** True when the text was written by a health check, not by a person. */
export function hasProbeMarker(text: string | null | undefined): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  return PROBE_MARKERS.some((m) => lower.includes(m));
}

/** A chat a health check opened: never in a person's rail, recents or recap. */
export function isProbeConversation(title: string | null | undefined): boolean {
  return hasProbeMarker(title);
}

/** The person's own chats: the list with the checks' threads taken out. */
export function withoutProbeConversations<T extends { title: string | null }>(rows: T[]): T[] {
  return rows.filter((r) => !isProbeConversation(r.title));
}
