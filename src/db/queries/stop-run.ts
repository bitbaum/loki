/** Taking a run off the queue and closing it as stopped by the person. */
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { orchestrationRuns, pendingCommands } from "@/db/schema";
import { emitRunEvent } from "@/db/queries/run-events";
import { tellOrangeCatRunClosed } from "@/lib/integrations/orangecat-run-update";
import { ORCH_STATE, ORCHESTRATION_OUTCOME } from "@/lib/orchestration/contract";

const STOPPED = { ok: false, error: "Stopped by you." };

/**
 * Take every open command of the run out of the queue. One UPDATE per side of
 * "has a computer claimed it", so a claim at the same moment either gets the
 * command or finds it gone. True when a computer already had one of them.
 */
export async function dequeueRun(userId: string, runId: string): Promise<{ starting: boolean }> {
  const open = and(
    eq(pendingCommands.userId, userId),
    sql`${pendingCommands.payload}->>'runId' = ${runId}`,
    inArray(pendingCommands.type, ["dispatch", "launch_agent", "inject"]),
    isNull(pendingCommands.executedAt),
  );
  await db
    .update(pendingCommands)
    .set({ claimedAt: new Date(), executedAt: new Date(), result: STOPPED })
    .where(and(open, isNull(pendingCommands.claimedAt)));
  const taken = await db
    .update(pendingCommands)
    .set({ executedAt: new Date(), result: STOPPED })
    .where(and(open, isNotNull(pendingCommands.claimedAt)))
    .returning({ id: pendingCommands.id });
  return { starting: taken.length > 0 };
}

/** False when the run had already ended. */
export async function closeRunStopped(userId: string, runId: string): Promise<boolean> {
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
  if (!closed) return false;
  void emitRunEvent(runId, userId, "closed", {
    outcome: ORCHESTRATION_OUTCOME.USER_ABORT,
    by: "stop",
  });
  // The person who pressed it knows; an app that sent the task does not.
  void tellOrangeCatRunClosed(closed);
  return true;
}

/**
 * Put a message into the start it was meant for, while no computer has it.
 * `added`: it goes in with the task. `starting`: too late to add, too early
 * to type. `none`: nothing waits under this name.
 */
export async function addToWaitingStart(
  userId: string,
  tab: string,
  message: string,
): Promise<"added" | "starting" | "none"> {
  const waiting = and(
    eq(pendingCommands.userId, userId),
    inArray(pendingCommands.type, ["dispatch", "launch_agent"]),
    sql`lower(${pendingCommands.payload}->>'tab') = lower(${tab})`,
    isNull(pendingCommands.executedAt),
  );
  const note = `\n\nAdded while this waited to start:\n${message}`;
  const [row] = await db
    .select({ id: pendingCommands.id, type: pendingCommands.type })
    .from(pendingCommands)
    .where(waiting)
    .orderBy(sql`(${pendingCommands.claimedAt} IS NOT NULL), ${pendingCommands.createdAt} DESC`)
    .limit(1);
  if (!row) return "none";
  const field = row.type === "dispatch" ? "prompt" : "initialPrompt";
  const added = await db
    .update(pendingCommands)
    .set({
      payload: sql`${pendingCommands.payload} || jsonb_build_object(${field}::text,
        CASE WHEN coalesce(${pendingCommands.payload}->>${field}::text, '') = '' THEN ${message}::text
             ELSE (${pendingCommands.payload}->>${field}::text) || ${note}::text END)`,
    })
    .where(and(eq(pendingCommands.id, row.id), waiting, isNull(pendingCommands.claimedAt)))
    .returning({ id: pendingCommands.id });
  return added.length > 0 ? "added" : "starting";
}
