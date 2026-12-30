/**
 * The words in a session's row (R103): its name, then AI tool · model ·
 * effort · state · branch. The sidebar, the phone's list, the empty state and
 * the pick list draw the same row from this, so a session cannot be "Ready"
 * in one and "Open" in another. Pure.
 */
import type { SessionState } from "@/lib/execution-status";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { earlierSessionStatus } from "@/lib/session-list-display";
import { sessionNow } from "@/lib/session-now";
import { sessionToolLine } from "@/lib/session-place";

export const STATE_WORD: Record<SessionState, string> = {
  working: "Working",
  waiting: "Asking you",
  failed: "Stopped with an error",
  queued: "Waiting for a place",
  idle: "Ready",
  done: "Finished",
};

/** One word or two for what a session is doing, and what it waits for (R56). */
export function sessionStateWord(
  s: Pick<SessionIndexRow, "state" | "waitingReason" | "activity" | "needsPin">,
): string {
  if (s.activity?.stalled) return "Stalled";
  if (s.state !== "waiting") return STATE_WORD[s.state];
  if (s.waitingReason === "permission") return "Waiting for your approval";
  if (s.waitingReason === "sign_in")
    return s.needsPin ? "Needs G: enter the sign-in code" : "Needs G: complete sign-in";
  if (s.waitingReason === "dialog") return "Needs G: respond to the dialog";
  if (s.waitingReason === "limit") return "AI usage ran out";
  if (s.waitingReason === "ci") return "Waiting for the checks";
  return STATE_WORD.waiting;
}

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
    meta: [sessionToolLine(s), sessionStateWord(s), s.branch].filter(Boolean).join(" · "),
    note: s.tab ? sessionNow(s, now).needs : null,
  };
}
