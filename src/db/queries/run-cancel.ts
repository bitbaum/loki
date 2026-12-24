import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { orchestrationRuns, pendingCommands } from "@/db/schema";
import { emitRunEvent } from "@/db/queries/run-events";
import { tellOrangeCatRunClosed } from "@/lib/integrations/orangecat-run-update";
import { ORCH_STATE, ORCHESTRATION_OUTCOME } from "@/lib/orchestration/contract";
import { builderSlotWaitLine } from "@/lib/execution-status";
import { CANCELLED_WARNING } from "@/lib/run-cancel";

const ofRun = (userId: string, runId: string) =>
  and(
    eq(pendingCommands.userId, userId),
    sql`${pendingCommands.payload}->>'runId' = ${runId}`,
    isNull(pendingCommands.executedAt),
  );

/**
 * Take a run's waiting commands out of the queue. One UPDATE on "nobody has
 * claimed it", so a computer claiming at the same moment either gets the
 * command or finds it gone, never both. Marked claimed as well as executed:
 * the claim query looks at claimed_at.
 */
export async function cancelQueuedCommandsOfRun(userId: string, runId: string): Promise<number> {
  const rows = await db
    .update(pendingCommands)
    .set({
      claimedAt: new Date(),
      executedAt: new Date(),
      result: { ok: false, error: "Cancelled by you.", warning: CANCELLED_WARNING },
    })
    .where(and(ofRun(userId, runId), isNull(pendingCommands.claimedAt)))
    .returning({ id: pendingCommands.id });
  return rows.length;
}

/** A computer holds one of the run's commands right now: it is starting. */
export async function runIsStarting(userId: string, runId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: pendingCommands.id })
    .from(pendingCommands)
    .where(and(ofRun(userId, runId), isNotNull(pendingCommands.claimedAt)))
    .limit(1);
  return Boolean(row);
}

/** Close the run as stopped by the person. False when it had already ended. */
export async function closeRunCancelled(userId: string, runId: string): Promise<boolean> {
  const [closed] = await db
    .update(orchestrationRuns)
    .set({
      state: ORCH_STATE.DONE,
      outcome: ORCHESTRATION_OUTCOME.USER_ABORT,
      finishedAt: new Date(),
    })
    .where(
      and(
        eq(orchestrationRuns.id, runId),
        eq(orchestrationRuns.userId, userId),
        isNull(orchestrationRuns.finishedAt),
      ),
    )
    .returning();
  if (closed) {
    void emitRunEvent(runId, userId, "closed", {
      outcome: ORCHESTRATION_OUTCOME.USER_ABORT,
      by: "cancel",
    });
    // The person who pressed it knows; an app that sent the task does not.
    void tellOrangeCatRunClosed(closed);
  }
  return Boolean(closed);
}

/** The runs still in the queue, no computer on them yet, and why each waits
 *  when a builder said so. */
export async function queuedRunReasons(
  userId: string,
  runIds: string[],
): Promise<Map<string, string | null>> {
  if (runIds.length === 0) return new Map();
  const runId = sql<string>`${pendingCommands.payload}->>'runId'`;
  const rows = await db
    .select({
      runId,
      lane: sql<unknown>`${pendingCommands.payload}->'heldLane'`,
      reason: sql<string | null>`${pendingCommands.payload}->>'heldReason'`,
    })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        isNull(pendingCommands.claimedAt),
        isNull(pendingCommands.executedAt),
        inArray(runId, runIds),
      ),
    );
  return new Map(
    rows.map((r) => [r.runId, r.lane || r.reason ? builderSlotWaitLine(r.lane ?? r.reason) : null]),
  );
}
