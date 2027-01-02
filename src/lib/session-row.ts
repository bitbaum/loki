/**
 * The words in a session's row (R103): its name, then AI tool · model ·
 * effort · state · branch. The sidebar, the phone's list, the empty state and
 * the pick list draw the same row from this, so a session cannot be "Ready"
 * in one and "Open" in another. Pure.
 */
import type { SessionIndexRow } from "@/lib/session-index-load";
import { earlierSessionStatus } from "@/lib/session-list-display";
import { sessionNow } from "@/lib/session-now";
import { sessionToolLine } from "@/lib/session-place";
import { sessionStatusWords } from "@/lib/session-status";

/** A tab the machine has open that the session index has not read yet. */
export const isStartingRow = (s: Pick<SessionIndexRow, "id">) => s.id.startsWith("starting:");

/** Loki's own session that ended. A session Loki did not start keeps its state. */
export const isEndedRow = (s: Pick<SessionIndexRow, "tab" | "liveness">) =>
  Boolean(s.tab) && s.liveness === "ended_resumable";

export function sessionRowWords(
  s: SessionIndexRow,
  timeZone?: string,
  now?: number,
): { meta: string; note: string | null } {
  if (isStartingRow(s)) {
    return { meta: ["Starting", s.branch].filter(Boolean).join(" · "), note: null };
  }
  if (isEndedRow(s)) {
    const known = s.provider ? sessionToolLine(s).replace(" · model unknown", "") : null;
    return {
      // Its folder is one tap away (SessionRow): a path tells most people nothing.
      meta: [known, s.branch?.trim()].filter(Boolean).join(" · "),
      note: earlierSessionStatus(s, now, timeZone).reason,
    };
  }
  return {
    meta: [sessionToolLine(s), sessionStatusWords(s), s.branch].filter(Boolean).join(" · "),
    note: s.tab ? sessionNow(s, now).needs : null,
  };
}
