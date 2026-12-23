/**
 * Steering a session by its lane tab ("Heidi~8ff7d94e").
 *
 * A lane tab is a session of a project, not a project, and tab-inject used to
 * look it up as one: found nothing, and either typed a bare prompt at a tab
 * or said `session-ended` for a lane whose work folder was still there. Here
 * the lane resolves to its project and its run, and one of four things is
 * true:
 *
 *  - the PTY is live and its agent is asking something → refused
 *    (`session-waiting`): a prompt typed now would answer the question;
 *  - the PTY is live → deliver (the CLI takes it at its next idle point when
 *    it is mid-turn);
 *  - the PTY is gone but the lane can be resumed → reopen the SAME work
 *    folder and conversation (`resume`), and deliver;
 *  - neither → `session-ended`.
 */
import { baseProjectKey, isDerivedRunTab } from "@/lib/run-tab";
import { SESSION_ENDED_CODE, sessionEndedBody } from "@/lib/session-ended";
import type { SessionRecord } from "@/lib/session-index";

export type LaneSteerPlan =
  | { kind: "not-a-lane" }
  | { kind: "deliver"; midTurn: boolean }
  | { kind: "resume"; resumeOf: string; project: string; provider: string; machine: string }
  | { kind: "refuse"; status: 409; body: Record<string, unknown> };

export const SESSION_WAITING_CODE = "session-waiting";

const WAITING_WORDS: Record<string, string> = {
  permission: "asking for permission",
  dialog: "showing a dialog",
  question: "asking a question",
  sign_in: "waiting for a sign-in",
  limit: "out of its AI tool's limit",
};

/** Pure: what a prompt for `tab` should do, given the session index's row. */
export function planLaneSteer(input: {
  tab: string;
  session:
    | (Pick<
        SessionRecord,
        "liveness" | "state" | "waitingReason" | "runId" | "provider" | "machine"
      > & { folder?: string | null })
    | null;
  /** The caller asked for a resume by name (`session: "resume"`). */
  wantsResume?: boolean;
  openUrl?: string | null;
}): LaneSteerPlan {
  const { tab, session } = input;
  if (!isDerivedRunTab(tab)) return { kind: "not-a-lane" };
  if (session?.liveness === "live_pty") {
    if (session.state === "waiting" && session.waitingReason && session.waitingReason !== "ci") {
      return {
        kind: "refuse",
        status: 409,
        body: {
          ok: false,
          code: SESSION_WAITING_CODE,
          tab,
          waitingReason: session.waitingReason,
          error: `The agent in "${tab}" is ${
            WAITING_WORDS[session.waitingReason] ?? "waiting"
          } on its screen, so this prompt was not sent: typed now, it would be taken as the answer.`,
          nextStep: "Answer it in the Terminal, then send the prompt again.",
          ...(input.openUrl ? { openUrl: input.openUrl } : {}),
        },
      };
    }
    return { kind: "deliver", midTurn: session.state === "working" };
  }
  // A session opened in the terminal has no run; its folder is what there is
  // to go back to.
  if (
    session?.provider &&
    (session.runId || (session.folder && input.wantsResume)) &&
    (session.liveness === "ended_resumable" || input.wantsResume)
  ) {
    return {
      kind: "resume",
      resumeOf: session.runId ?? "",
      project: baseProjectKey(tab),
      provider: session.provider,
      machine: session.machine,
    };
  }
  return { kind: "refuse", status: 409, body: sessionEndedBody(tab, "send") };
}

/** The runner refused a resume because the lane's folder is gone. */
export function isSessionEndedError(error: string | null | undefined): boolean {
  return Boolean(error && error.startsWith(`${SESSION_ENDED_CODE}:`));
}
