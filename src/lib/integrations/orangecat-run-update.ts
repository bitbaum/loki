/**
 * How a run that OrangeCat started comes back to OrangeCat.
 *
 * A task sent through /api/orangecat/task answered with a run id, and that was
 * the last OrangeCat heard: a to-do handed to a bot could only poll for ninety
 * seconds and then forget the run. The run now remembers who asked and the
 * caller's own reference, and every close, and every stop to ask a question,
 * is posted back over the signed rail.
 *
 * The origin is kept in the run's payload as `orangecat` and read back through
 * a schema: a payload is JSON from the database, not a type.
 */
import { z } from "zod";
import { logDebug } from "@/db/queries/debug-logs";
import type { OrchestrationRun } from "@/db/schema/orchestration-runs";
import {
  postSignedToOrangeCat,
  type SignedPostResult,
} from "@/lib/integrations/orangecat-signed-post";
import { ORCHESTRATION_OUTCOME } from "@/lib/orchestration/contract";
import { runSessionUrl } from "@/lib/orchestration/question-notice";
import { runReportText } from "@/lib/orchestration/summary";
import { redactSecrets, redactedErrorText } from "@/lib/secret-redact";

export const RUN_REF_MAX_CHARS = 100;
const RUN_UPDATE_PATH = "/api/integrations/loki/run-update";
const TASK_MAX_CHARS = 200;
const REPORT_MAX_CHARS = 1000;

const Origin = z.object({
  /** The OrangeCat actor whose task this is. */
  actorId: z.uuid(),
  /** What was asked, in the person's words, not the prompt built around them. */
  task: z.string().transform((s) => s.slice(0, TASK_MAX_CHARS)),
  /** The caller's own reference, given back as it came. */
  ref: z.string().max(RUN_REF_MAX_CHARS).nullable().default(null),
});
export type OrangeCatRunOrigin = z.infer<typeof Origin>;

export type RunUpdateState = "working" | "needs_you" | "done" | "failed" | "stopped";

type ReportedRun = Pick<
  OrchestrationRun,
  "id" | "projectId" | "projectKey" | "payload" | "summary" | "outcome"
>;

export function newOrangeCatOrigin(sent: {
  actorId: string;
  task: string;
  ref?: string;
}): OrangeCatRunOrigin {
  return Origin.parse(sent);
}

/** Who on OrangeCat started this run, or null when nobody there did. */
export function orangeCatOriginOf(payload: unknown): OrangeCatRunOrigin | null {
  const kept = (payload as { orangecat?: unknown } | null | undefined)?.orangecat;
  const parsed = Origin.safeParse(kept);
  return parsed.success ? parsed.data : null;
}

export function closedRunState(outcome: string | null): RunUpdateState {
  if (outcome === ORCHESTRATION_OUTCOME.SUCCESS || outcome === ORCHESTRATION_OUTCOME.PARTIAL)
    return "done";
  return outcome === ORCHESTRATION_OUTCOME.USER_ABORT ? "stopped" : "failed";
}

/** The message, as OrangeCat's door reads it. `issuedAt` is the moment of sending. */
export function runUpdateBody(
  run: ReportedRun,
  origin: OrangeCatRunOrigin,
  state: RunUpdateState,
  opts: { question?: string | null; now?: Date } = {},
): Record<string, unknown> {
  const report =
    state === "needs_you"
      ? (opts.question?.trim() ?? "")
      : state === "working"
        ? ""
        : redactSecrets(runReportText(run) || (run.payload?.note ?? ""));
  // "done" is the only word the door has for work that landed in part.
  const partly = state === "done" && run.outcome === ORCHESTRATION_OUTCOME.PARTIAL;
  const summary = [partly ? "Partly done." : "", report].filter(Boolean).join(" ");
  return {
    actorId: origin.actorId,
    issuedAt: (opts.now ?? new Date()).toISOString(),
    runId: run.id,
    state,
    project: { id: run.projectId ?? run.projectKey, name: run.projectKey },
    task: origin.task,
    summary: summary.slice(0, REPORT_MAX_CHARS) || null,
    url: runSessionUrl(run),
    ref: origin.ref,
  };
}

/** Waits before each further try: a restart of the other side takes about a minute. */
const RETRY_WAITS_MS = [2_000, 15_000, 60_000];

/** A refusal of the message itself will not change by sending it again. */
const worthRetrying = (r: SignedPostResult) =>
  !r.ok && r.status !== null ? r.status >= 500 || r.status === 429 || r.status === 408 : !r.ok;

/**
 * Post the run's state to OrangeCat when OrangeCat started it; nothing for any
 * other run. Never throws and is never waited for: a close must not depend on
 * another product answering.
 */
export async function tellOrangeCatAboutRun(
  run: ReportedRun,
  state: RunUpdateState,
  opts: {
    question?: string | null;
    post?: typeof postSignedToOrangeCat;
    waits?: readonly number[];
    /** Asked before a further try: a late "needs you" must not land after the
     *  answer or the end of the run, which carry an earlier time. */
    stillTrue?: () => Promise<boolean>;
  } = {},
): Promise<void> {
  try {
    const origin = orangeCatOriginOf(run.payload);
    if (!origin) return;
    const post = opts.post ?? postSignedToOrangeCat;
    const waits = opts.waits ?? RETRY_WAITS_MS;
    for (let tries = 0; ; tries++) {
      // Built again each time: the receiver refuses a message older than five minutes.
      const sent = await post(
        RUN_UPDATE_PATH,
        runUpdateBody(run, origin, state, { question: opts.question }),
      );
      if (sent.ok) return;
      if (!worthRetrying(sent) || tries >= waits.length) {
        void logDebug({
          source: "integrations/orangecat-run-update",
          level: "warn",
          message: `OrangeCat did not take the ${state} of run ${run.id}: ${sent.error}`,
          meta: { tries: tries + 1 },
        });
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, waits[tries]));
      if (opts.stillTrue && !(await opts.stillTrue())) return;
    }
  } catch (e) {
    console.error("[orangecat] telling a run's state failed:", redactedErrorText(e));
  }
}

/** The same, for a run that has just closed. */
export function tellOrangeCatRunClosed(run: ReportedRun): Promise<void> {
  return tellOrangeCatAboutRun(run, closedRunState(run.outcome));
}
