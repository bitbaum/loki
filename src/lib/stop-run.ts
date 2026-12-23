/** What "stop this run" has to do, given where the run is. Pure. */
import { isDerivedRunTab } from "@/lib/run-tab";

/** What an agent's screen takes as "stop this turn". */
export const STOP_TURN_KEY = "\x1b";

export type StopStep =
  /** Nothing of it is on a computer: closing the record is all there is. */
  | { kind: "close-run" }
  /** Its session is its own: end the session. */
  | { kind: "end-session"; tab: string }
  /** It is one turn in the project's shared session, which may hold the
   *  person's conversation: stop the turn, keep the session. */
  | { kind: "stop-turn"; tab: string };

export function stopStep(run: {
  /** A computer has taken it and has not said how it went. */
  starting: boolean;
  /** The prompt reached an agent. */
  delivered: boolean;
  projectKey: string;
  sessionTab: string | null;
  /** The session is open on a computer now; null when no computer says. */
  sessionOpen: boolean | null;
}): StopStep {
  if (!run.starting && !run.delivered) return { kind: "close-run" };
  const tab = run.sessionTab ?? run.projectKey;
  if (isDerivedRunTab(tab)) return { kind: "end-session", tab };
  // Taken, but its session is not open yet: if it opens after all, it holds
  // nothing but this run, so it is ended too.
  if (run.starting && run.sessionOpen === false) return { kind: "end-session", tab };
  return { kind: "stop-turn", tab };
}
