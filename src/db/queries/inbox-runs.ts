/**
 * The runs as the Inbox reads them: what failed lately, what each was asked to
 * do, and whether the person put the failure away. The Inbox is where that is
 * decided, so the mark is written and read here only.
 */
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { orchestrationRuns } from "@/db/schema/orchestration-runs";
import type { RunFollowUp } from "@/lib/runs/follow-up";

/** More than this in the window and the oldest are left out. */
const RUNS_MAX = 400;

export type InboxRun = {
  id: string;
  projectKey: string;
  intent: string;
  outcome: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  error: string | null;
  followUp: RunFollowUp | null;
  dismissed: boolean;
};

/** Every run since `since`, newest first, without what it printed. */
export async function listInboxRuns(userId: string, since: Date): Promise<InboxRun[]> {
  return db
    .select({
      id: orchestrationRuns.id,
      projectKey: orchestrationRuns.projectKey,
      intent: orchestrationRuns.intent,
      outcome: orchestrationRuns.outcome,
      startedAt: orchestrationRuns.startedAt,
      finishedAt: orchestrationRuns.finishedAt,
      error: sql<string | null>`${orchestrationRuns.payload}->>'error'`,
      followUp: sql<RunFollowUp | null>`${orchestrationRuns.payload}->'followUp'`,
      dismissed: sql<boolean>`(${orchestrationRuns.payload}->>'inboxDismissedAt') is not null`,
    })
    .from(orchestrationRuns)
    .where(and(eq(orchestrationRuns.userId, userId), gt(orchestrationRuns.startedAt, since)))
    .orderBy(desc(orchestrationRuns.startedAt))
    .limit(RUNS_MAX);
}

/** Put failed runs away. Scoped to the account; returns the project of each one it marked. */
export async function dismissInboxRuns(
  userId: string,
  runIds: readonly string[],
  now = new Date(),
): Promise<string[]> {
  if (runIds.length === 0) return [];
  const rows = await db
    .update(orchestrationRuns)
    .set({
      payload: sql`jsonb_set(COALESCE(payload, '{}'), '{inboxDismissedAt}', to_jsonb(${now.toISOString()}::text))`,
    })
    .where(and(eq(orchestrationRuns.userId, userId), inArray(orchestrationRuns.id, [...runIds])))
    .returning({ projectKey: orchestrationRuns.projectKey });
  return rows.map((row) => row.projectKey);
}
