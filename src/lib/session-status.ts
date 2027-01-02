/**
 * What a session is doing, said once. The session index decides the state
 * (lib/session-index); this turns it into one key and one wording, and every
 * place that names a session's state reads it here: the sidebar, the phone's
 * header, the tab, the side pane, the lists, a project's page and Compute.
 *
 * On 2 Jan 2027 one session was Ready, Live, Needs you, "Nothing needs you"
 * and Idle for 17 h at the same moment, because five places each had their own
 * source and their own words. Being connected to a session is not a state of
 * the session: a screen says so only while it is connecting. Pure.
 */
import type { SessionState, SessionWaitingReason } from "@/lib/execution-status";
import { isPersonTab } from "@/lib/home-terminal";

export type SessionStatus =
  "needs-you" | "stalled" | "working" | "failed" | "queued" | "done" | "idle";

/** The facts a status is read from; a session index row has them all. */
export type SessionFacts = {
  state: SessionState;
  waitingReason: SessionWaitingReason;
  activity?: { stalled: boolean } | null;
  needsPin?: boolean;
};

export const SESSION_STATUS_WORDS: Record<SessionStatus, string> = {
  "needs-you": "Needs you",
  stalled: "Stalled",
  working: "Working",
  failed: "Stopped with an error",
  queued: "Waiting for a place",
  done: "Finished",
  idle: "Idle",
};

/** What a session that needs the person needs, after "Needs you: ". */
function needOf(s: SessionFacts): string | null {
  switch (s.waitingReason) {
    case "permission":
      return "approval";
    case "dialog":
      return "pick an option";
    case "sign_in":
      return s.needsPin ? "enter the sign-in code" : "sign in";
    case "question":
      return "an answer";
    default:
      return null;
  }
}

export function sessionStatusOf(s: SessionFacts): SessionStatus {
  // Waiting for the checks is work going on: nothing is asked of the person.
  if (s.state === "waiting") return s.waitingReason === "ci" ? "working" : "needs-you";
  if (s.state === "working") return s.activity?.stalled ? "stalled" : "working";
  return s.state;
}

/** The status in words, with what it needs: "Needs you: approval". */
export function sessionStatusWords(s: SessionFacts): string {
  const status = sessionStatusOf(s);
  // Nothing a person does in the session brings usage back.
  if (s.state === "waiting" && s.waitingReason === "limit") return "AI usage ran out";
  const word = SESSION_STATUS_WORDS[status];
  const need = status === "needs-you" ? needOf(s) : null;
  return need ? `${word}: ${need}` : word;
}

/** The open sessions among a machine's tabs. Its own terminal is not one. */
export function openSessionTabs(tabs: readonly string[] | null | undefined): string[] {
  return (tabs ?? []).filter((tab) => !isPersonTab(tab));
}
