import { timeAgo } from "@/lib/dates";
import { memoryGauge } from "@/lib/session-memory";
import { humanStep, type SessionWaitingReason } from "@/lib/execution-status";
import type { SessionIndexRow } from "@/lib/session-index-load";

/**
 * What is going on in a session, in a sentence or two (R68). Every word comes
 * from the session index, so it costs no tokens, is there with every AI tool
 * out of its limit, and cannot disagree with the session's row. Loki's longer
 * answer is asked for; this is always there.
 */
export type SessionNow = {
  /** What it does now, and its last step. */
  now: string;
  /** What it needs from the person; null when nothing. */
  needs: string | null;
  /** When the session last did something: "2m ago"; null when not recorded. */
  updated: string | null;
};

export const SESSION_NEEDS: Record<NonNullable<SessionWaitingReason>, string | null> = {
  permission: "It needs your yes or no before it goes on.",
  dialog: "It shows a choice and waits for you to pick.",
  question: "It asked you a question.",
  sign_in: "Its AI tool needs you to sign in.",
  limit: "Its AI tool has no usage left.",
  ci: null,
};

const sentence = (text: string) => `${text.replace(/[\s.…]+$/, "")}.`;

export function sessionNow(
  s: Pick<
    SessionIndexRow,
    | "state"
    | "waitingReason"
    | "activity"
    | "lastActivityAt"
    | "lastOutputAt"
    | "heavyLockWaitSince"
    | "unsentInput"
    | "memory"
    | "budget"
  >,
  now = Date.now(),
): SessionNow {
  const latest = Math.max(
    s.activity?.lastActivityAt ?? 0,
    Date.parse(s.lastOutputAt ?? "") || 0,
    Date.parse(s.lastActivityAt ?? "") || 0,
  );
  const updated = latest ? timeAgo(latest, now) : null;
  const step = humanStep(s.activity?.lastAction);
  const last = step ? ` Last step: ${sentence(step)}` : "";

  let doing: string;
  let needs: string | null = null;
  if (s.state === "waiting") {
    doing = s.waitingReason === "ci" ? "Waiting for the checks to finish." : "Waiting for you.";
    needs = s.waitingReason ? SESSION_NEEDS[s.waitingReason] : "It stopped to ask you something.";
  } else if (s.state === "working" && s.heavyLockWaitSince) {
    doing = `Waiting its turn for a heavy step on this computer.${last}`;
  } else if (s.state === "working" && s.activity?.stalled) {
    doing = `Stalled.${last}`;
    needs = "Look at it, or tell it to go on.";
  } else if (s.state === "working") {
    doing = step ? `Working. ${sentence(step)}` : "Working.";
  } else if (s.state === "queued") {
    doing = "Starting.";
  } else if (s.state === "failed") {
    doing = "Its last run failed.";
    needs = "Look at what it printed.";
  } else {
    doing = "Not working on anything now.";
    if (s.unsentInput) needs = "There are words in its box that were not sent.";
  }
  const memory = memoryGauge(s.memory)?.note;
  const near = memory ? `Memory: ${memory[0]!.toLowerCase()}${memory.slice(1)}` : null;
  return { now: doing, needs: needs ?? s.budget?.line ?? near, updated };
}
