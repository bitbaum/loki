/**
 * Cancelling one run (R73). Pure, so the page, the route and the tests share
 * one rule for what "stop it" means.
 */
import { isDerivedRunTab } from "@/lib/run-tab";

/** Marks a command the person cancelled: never offered for Retry. */
export const CANCELLED_WARNING = "cancelled";

/** What an agent's screen takes as "stop this turn". */
export const STOP_TURN_KEY = "\x1b";

export type CancelStep =
  /** It never started: closing the record is all there is to do. */
  | { kind: "close-only" }
  | { kind: "refuse"; error: string }
  /** The run has a session of its own: end that session. */
  | { kind: "close-session"; tab: string }
  /** The run is one turn in the project's shared session, which may hold the
   *  person's conversation: stop the turn and leave the session open. */
  | { kind: "stop-turn"; tab: string };

export function cancelStep(run: {
  /** Commands taken out of the queue just now. */
  dequeued: number;
  starting: boolean;
  delivered: boolean;
  projectKey: string;
  sessionTab: string | null;
  runnerConnected: boolean;
}): CancelStep {
  if (run.starting) {
    return {
      kind: "refuse",
      error: "It is starting on a computer right now. Cancel it again in a minute.",
    };
  }
  if (run.dequeued > 0 || !run.delivered) return { kind: "close-only" };
  if (!run.runnerConnected) {
    return {
      kind: "refuse",
      error: "The computer it runs on is offline, so Loki cannot stop it now.",
    };
  }
  const tab = run.sessionTab ?? run.projectKey;
  return isDerivedRunTab(tab) ? { kind: "close-session", tab } : { kind: "stop-turn", tab };
}
