import { NextRequest, NextResponse } from "next/server";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { getApiUserId } from "@/lib/session";
import { getOrchestrationRunById, updateOrchestrationRun } from "@/db/queries/orchestration-runs";
import type { RunnerChannel } from "@/db/schema/pending-commands";
import { enqueueTabCommand } from "@/db/queries/pending-commands";
import { closeRunStopped, dequeueRun } from "@/db/queries/stop-run";
import { publishFastLaneEvent } from "@/lib/bridge-publish";
import { tabAlive } from "@/lib/run-status";
import { runnerTabsFor } from "@/lib/runner-tabs";
import { forgetScreen } from "@/lib/sse-bus";
import { STOP_TURN_KEY, stopStep } from "@/lib/stop-run";
import { inferOutcome } from "@/lib/orchestration";
import { ORCHESTRATION_TASK_SUMMARY_FIELDS } from "@/lib/orchestration";
import { buildOrchestrationSummary } from "@/lib/orchestration/summary";
import {
  ORCHESTRATION_OUTCOME,
  ORCHESTRATION_OUTCOMES,
  type OrchestrationOutcome,
} from "@/db/schema/orchestration-runs";
import { isFailingOutcome } from "@/lib/events";

const FinishBody = z.object({
  // Outcome can be supplied directly (e.g. user_abort from a cancel button)
  // or omitted to let infer-outcome derive it from the handoff.
  outcome: z.enum(ORCHESTRATION_OUTCOMES).optional(),
  summary: z
    .object(
      Object.fromEntries(
        ORCHESTRATION_TASK_SUMMARY_FIELDS.map((f) => [f, z.string().trim().max(4000).optional()]),
      ) as Record<(typeof ORCHESTRATION_TASK_SUMMARY_FIELDS)[number], z.ZodOptional<z.ZodString>>,
    )
    .optional(),
  durationMs: z.number().int().nonnegative().optional(),
  error: z.string().trim().max(2000).optional(),
  userAbort: z.boolean().optional(),
});

/**
 * A person's Stop: the queue first, so no computer can start it any more; then
 * whatever a computer already runs of it; then the record. Works at every
 * stage, a run a computer took and never opened included.
 */
async function stopRun(userId: string, runId: string): Promise<NextResponse> {
  const run = await getOrchestrationRunById(userId, runId);
  if (!run) return jsonError("Run not found", 404);
  if (run.finishedAt) return jsonError("This run has already ended.", 409);
  const { starting } = await dequeueRun(userId, runId);
  // Read again after the queue: a computer may have delivered it in between.
  const payload = (await getOrchestrationRunById(userId, runId))?.payload ?? run.payload;
  const ranOn = payload?.ranOn?.channel ?? payload?.oneOffChannel;
  const channel: RunnerChannel | null = ranOn === "cloud" || ranOn === "local" ? ranOn : null;
  const tab = payload?.sessionTab ?? run.projectKey;
  const { runner, fresh } = await runnerTabsFor(userId, tab, channel, Date.now());
  const sessionOpen = tabAlive(tab, runner, fresh);
  const step = stopStep({
    starting,
    delivered: Boolean(payload?.deliveredAt || payload?.lastProgressAt || payload?.ranOn),
    projectKey: run.projectKey,
    sessionTab: payload?.sessionTab ?? null,
    sessionOpen,
  });
  const where = channel ? { channel } : {};
  if (step.kind === "end-session") {
    forgetScreen(userId, step.tab);
    await enqueueTabCommand(userId, "close_tab", { tab: step.tab, ...where });
  } else if (step.kind === "stop-turn" && sessionOpen !== false) {
    await publishFastLaneEvent({
      kind: "rawkey",
      u: userId,
      tab: step.tab,
      b: STOP_TURN_KEY,
      ...(channel ? { ch: channel } : {}),
    });
  }
  if (!(await closeRunStopped(userId, runId))) {
    return jsonError("This run has already ended.", 409);
  }
  return jsonOk({
    outcome: ORCHESTRATION_OUTCOME.USER_ABORT,
    runId,
    stopped: step.kind,
    // No computer reported in: the record is closed, the agent may not be.
    ...(step.kind !== "close-run" && sessionOpen === null
      ? {
          note: "The computer it ran on is offline. It is closed here; its session may still be open there.",
        }
      : {}),
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid run id" }, { status: 400 });
  }

  const dataOrResp = await readJsonBody(req, FinishBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const body = dataOrResp;
  if (body.userAbort) return stopRun(userId, id);

  // Built from the SSOT field array (not a hand-written literal) so every
  // contract field — including block-reason / no-op-count — is persisted.
  const summary = body.summary ? buildOrchestrationSummary(body.summary) : null;

  const outcome: OrchestrationOutcome =
    body.outcome ??
    inferOutcome({
      summary,
      durationMs: body.durationMs,
      error: body.error ?? null,
      userAbort: false,
    });

  const updated = await updateOrchestrationRun(
    id,
    {
      state: isFailingOutcome(outcome) ? "error" : "done",
      outcome,
      summary: summary ?? undefined,
      finishedAt: new Date(),
    },
    userId,
  );

  if (!updated) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, outcome, runId: id });
}
