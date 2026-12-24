/**
 * What the person was last asked by a run, kept on the run itself
 * (`payload.questionTold`) so one question is one message.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { orchestrationRuns, type OrchestrationRun } from "@/db/schema/orchestration-runs";
import { RUN_BLOCKED } from "@/lib/run-progress";
import { redactSecrets } from "@/lib/secret-redact";

/**
 * The right to tell the person this question, given once: the run when nobody
 * was told it yet, null when they were or the run is over. One statement, so
 * two beats at the same moment cannot both send it.
 *
 * A beat that could not read the question off the screen (`""`) is the same
 * stop as the beat before or after it that could.
 */
export async function claimRunQuestion(
  runId: string,
  userId: string,
  question: string,
): Promise<OrchestrationRun | null> {
  const text = redactSecrets(question);
  const told = JSON.stringify({ questionTold: text });
  const payload = orchestrationRuns.payload;
  const lastQuestion = sql`${payload}->>'questionTold'`;
  const another = text
    ? sql`(${lastQuestion} <> '' AND ${lastQuestion} <> ${text}::text)`
    : sql`false`;
  const [row] = await db
    .update(orchestrationRuns)
    .set({ payload: sql`COALESCE(${payload}, '{}'::jsonb) || ${told}::jsonb` })
    .where(
      and(
        eq(orchestrationRuns.id, runId),
        eq(orchestrationRuns.userId, userId),
        isNull(orchestrationRuns.finishedAt),
        sql`(${lastQuestion} IS NULL OR ${another})`,
      ),
    )
    .returning();
  return row ?? null;
}

/**
 * The run works again, so its question was answered: forget it, and the same
 * one asked later is told again. The run when there was one to forget, else
 * null, which is every ordinary beat and writes nothing.
 */
export async function forgetRunQuestion(
  runId: string,
  userId: string,
): Promise<OrchestrationRun | null> {
  const payload = orchestrationRuns.payload;
  const [row] = await db
    .update(orchestrationRuns)
    .set({ payload: sql`${payload} - 'questionTold'::text` })
    .where(
      and(
        eq(orchestrationRuns.id, runId),
        eq(orchestrationRuns.userId, userId),
        isNull(orchestrationRuns.finishedAt),
        sql`${payload}->>'questionTold' IS NOT NULL`,
      ),
    )
    .returning();
  return row ?? null;
}

/** Is the open run waiting for an answer (`asking`), or at work? False once it is over. */
export async function isRunAsking(
  runId: string,
  userId: string,
  asking: boolean,
): Promise<boolean> {
  const [row] = await db
    .select({ finishedAt: orchestrationRuns.finishedAt, payload: orchestrationRuns.payload })
    .from(orchestrationRuns)
    .where(and(eq(orchestrationRuns.id, runId), eq(orchestrationRuns.userId, userId)))
    .limit(1);
  if (!row || row.finishedAt) return false;
  return (row.payload?.blocked === RUN_BLOCKED.PERMISSION) === asking;
}
