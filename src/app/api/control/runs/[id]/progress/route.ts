import { NextResponse, type NextRequest } from "next/server";
import { getApiUserId } from "@/lib/session";
import { isValidUuid } from "@/lib/utils";
import {
  closeRunAgentExited,
  closeRunShipped,
  stampRunProgress,
} from "@/db/queries/orchestration-runs";
import { emitRunEvent } from "@/db/queries/run-events";
import { notifyRunAnswered, notifyRunQuestion } from "@/lib/orchestration/notify-question";
import { cleanBranchName } from "@/lib/run-branches";
import { notePushTokenRefused } from "@/lib/alerts/push-token-refused";
import { redactSecrets } from "@/lib/secret-redact";
import {
  RUN_BLOCKED,
  RUN_QUESTION_MAX_CHARS,
  RUN_STEP_MAX_CHARS,
  SHIPPED_PR_URL_RE,
  isRunBusy,
  isWorkingBeat,
} from "@/lib/run-progress";

/**
 * Runner heartbeat for a dispatched run — PATCH /api/control/runs/:id/progress
 * body: { outputBytes: number, lastOutputAt: ISO }. Bearer runner token, like
 * the command ack. Answers { ok, live } — live:false once the run is closed,
 * which tells the runner to stop beating. Contract: src/lib/run-progress.ts.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isValidUuid(id)) return NextResponse.json({ error: "Invalid run id" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as {
    outputBytes?: unknown;
    lastOutputAt?: unknown;
    lastLogAt?: unknown;
    blocked?: unknown;
    busy?: unknown;
    step?: unknown;
    question?: unknown;
    shipped?: unknown;
    branch?: unknown;
    upstream?: unknown;
  };
  const outputBytes =
    typeof body.outputBytes === "number" && Number.isFinite(body.outputBytes)
      ? Math.max(0, Math.min(Math.round(body.outputBytes), 1_000_000_000))
      : 0;
  const lastOutputAt =
    typeof body.lastOutputAt === "string" && !Number.isNaN(Date.parse(body.lastOutputAt))
      ? body.lastOutputAt
      : null;
  // The runner can name why a quiet agent is quiet. "Waiting for a sign-in" is
  // the operator's problem RIGHT NOW; "thinking" is nobody's. Before this, both
  // looked identical from here and the row could only report the silence.
  const blocked =
    body.blocked === RUN_BLOCKED.AUTH ||
    body.blocked === RUN_BLOCKED.PERMISSION ||
    body.blocked === RUN_BLOCKED.EXITED
      ? body.blocked
      : null;
  // The agent's own question at a tool-approval prompt — shown as text only.
  const question =
    (blocked === RUN_BLOCKED.PERMISSION || blocked === RUN_BLOCKED.EXITED) &&
    typeof body.question === "string"
      ? redactSecrets(body.question)
          .replace(/[\u0000-\u001f\u007f]+/g, " ")
          .trim()
          .slice(0, RUN_QUESTION_MAX_CHARS) || null
      : null;
  // What the agent is doing now, read by the runner from the session log. It
  // is the agent's own words, so it is shown as text and never as markup.
  const step =
    typeof body.step === "string"
      ? body.step
          .replace(/[\u0000-\u001f\u007f]+/g, " ")
          .trim()
          .slice(0, RUN_STEP_MAX_CHARS) || null
      : null;

  // The branch the agent's checkout is on: what ties a pull request to this
  // run, instead of "the newest one opened since it started".
  // And the remote branch it pushes to, which an agent can name differently
  // (`git push origin HEAD:fix/x`): the pull request's head is that one.
  const branch = cleanBranchName(body.branch);
  const upstream = cleanBranchName(body.upstream);

  // A trickle from an agent idle at its prompt is not work: it keeps the run
  // alive (live), but does not move lastProgressAt, which is what Working,
  // the lane and the reaper read.
  // Nor is silence at the builder's heavy-step lock idleness: the session is
  // waiting its turn for a typecheck or a test run, or running one.
  const busy = isRunBusy(body.busy) ? body.busy : null;
  const quietMs = lastOutputAt === null ? null : Date.now() - Date.parse(lastOutputAt);
  const working = isWorkingBeat({ outputBytes, blocked, busy, quietMs });
  const logMs = typeof body.lastLogAt === "string" ? Date.parse(body.lastLogAt) : NaN;
  const lastLogAt = Number.isFinite(logMs)
    ? new Date(Math.min(logMs, Date.now())).toISOString()
    : null;
  const live = await stampRunProgress(
    id,
    userId,
    blocked,
    step,
    question,
    [branch, upstream],
    working,
    lastLogAt,
  );
  if (live && working) {
    void emitRunEvent(id, userId, "progress", { outputBytes, lastOutputAt });
  }
  if (live) {
    // Once per stretch of being blocked, not once per beat: the runner clears
    // the flag as soon as the agent prints, so a new event means a new block.
    if (blocked)
      void emitRunEvent(id, userId, "blocked", {
        reason:
          blocked === RUN_BLOCKED.AUTH
            ? "agent is not signed in"
            : blocked === RUN_BLOCKED.EXITED
              ? `agent stopped: ${question ?? "its process ended"}`
              : `agent is asking: ${question ?? "permission to run a tool"}`,
      });
  }
  if (live && blocked === RUN_BLOCKED.PERMISSION) void notifyRunQuestion(id, userId, question);
  if (live && working && !blocked) void notifyRunAnswered(id, userId);
  // A dead agent is a finished run: Failed, with the cause, at once.
  const shipped =
    !blocked && typeof body.shipped === "string" && SHIPPED_PR_URL_RE.test(body.shipped)
      ? body.shipped
      : null;
  if (live && shipped) {
    const closed = await closeRunShipped(id, userId, shipped);
    // `closed`: this beat closed the run, so the runner may stop the agent.
    return NextResponse.json({ ok: true, live: false, closed: closed !== null });
  }
  if (live && blocked === RUN_BLOCKED.EXITED) {
    // A salvage push GitHub refused says so in the reason (salvage-plan).
    void notePushTokenRefused(userId, question);
    await closeRunAgentExited(id, userId, question ?? "its process ended");
    return NextResponse.json({ ok: true, live: false });
  }
  return NextResponse.json({ ok: true, live });
}
