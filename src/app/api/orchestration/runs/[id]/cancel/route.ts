import { NextRequest, NextResponse } from "next/server";
import { getOrchestrationRunById } from "@/db/queries/orchestration-runs";
import { enqueueTabCommand } from "@/db/queries/pending-commands";
import {
  cancelQueuedCommandsOfRun,
  closeRunCancelled,
  runIsStarting,
} from "@/db/queries/run-cancel";
import { jsonError, jsonOk, readIdParam } from "@/lib/api/route-helpers";
import { publishFastLaneEvent } from "@/lib/bridge-publish";
import { executionAccessErrorBody, resolveQueuedExecution } from "@/lib/execution-access";
import { cancelStep, STOP_TURN_KEY } from "@/lib/run-cancel";
import { getApiUserId } from "@/lib/session";
import { forgetScreen } from "@/lib/sse-bus";

// POST /api/orchestration/runs/:id/cancel — stop one queued or running run
// (R73). The queue goes first: once its command is out, no computer can start it.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const run = await getOrchestrationRunById(userId, id);
  if (!run) return jsonError("Run not found", 404);
  if (run.finishedAt) return jsonError("This run has already ended.", 409);

  const dequeued = await cancelQueuedCommandsOfRun(userId, id);
  const starting = await runIsStarting(userId, id);
  // Read again after the queue: a computer may have taken it in between.
  const payload = (await getOrchestrationRunById(userId, id))?.payload ?? run.payload;
  const delivered = Boolean(payload?.deliveredAt || payload?.lastProgressAt || payload?.ranOn);
  const ranOn = payload?.ranOn?.channel ?? payload?.oneOffChannel;
  const execution = await resolveQueuedExecution(userId, {
    defaultChannel: "cloud",
    requestedChannel: ranOn === "cloud" || ranOn === "local" ? ranOn : null,
  });
  const step = cancelStep({
    dequeued,
    starting,
    delivered,
    projectKey: run.projectKey,
    sessionTab: payload?.sessionTab ?? null,
    runnerConnected: execution.ok && execution.runnerConnected,
  });
  if (step.kind === "refuse") return jsonError(step.error, 409);
  if (step.kind !== "close-only") {
    if (!execution.ok) {
      return NextResponse.json(executionAccessErrorBody(execution), { status: execution.status });
    }
    const channel = execution.channel ? { channel: execution.channel } : {};
    if (step.kind === "close-session") {
      forgetScreen(userId, step.tab);
      await enqueueTabCommand(userId, "close_tab", { tab: step.tab, ...channel });
    } else {
      await publishFastLaneEvent({
        kind: "rawkey",
        u: userId,
        tab: step.tab,
        b: STOP_TURN_KEY,
        ...(execution.channel ? { ch: execution.channel } : {}),
      });
    }
  }
  const closed = await closeRunCancelled(userId, id);
  if (!closed) return jsonError("This run has already ended.", 409);
  return jsonOk({ cancelled: true, stopped: step.kind });
}
