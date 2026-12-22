import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { orchestrationRuns } from "@/db/schema";
import { ORCHESTRATION_OUTCOME } from "@/lib/orchestration/contract";
import type { OutcomeCount } from "@/lib/routing-outcomes";

const WINDOW_MS = 60 * 24 * 60 * 60_000;

/**
 * How this account's runs ended, by kind of work, tool and model, over the
 * last 60 days. Only runs an agent really had: one the person stopped, or one
 * that never reached a computer, says nothing about the model.
 */
export async function routingOutcomeCounts(
  userId: string,
  now = Date.now(),
): Promise<OutcomeCount[]> {
  const workClass = sql<string | null>`${orchestrationRuns.payload}->>'workClass'`;
  const model = sql<string | null>`${orchestrationRuns.payload}->>'model'`;
  return (
    db
      .select({
        workClass,
        aiTool: orchestrationRuns.adapter,
        model,
        results: sql<number>`count(*)::int`,
        passed: sql<number>`(count(*) filter (where ${orchestrationRuns.outcome} = 'success'))::int`,
      })
      .from(orchestrationRuns)
      .where(
        and(
          eq(orchestrationRuns.userId, userId),
          gt(orchestrationRuns.finishedAt, new Date(now - WINDOW_MS)),
          inArray(orchestrationRuns.outcome, [
            ORCHESTRATION_OUTCOME.SUCCESS,
            ORCHESTRATION_OUTCOME.PARTIAL,
            ORCHESTRATION_OUTCOME.ERROR,
            ORCHESTRATION_OUTCOME.TIMEOUT,
            ORCHESTRATION_OUTCOME.HANG,
          ]),
          sql`${orchestrationRuns.payload}->>'deliveredAt' IS NOT NULL`,
          sql`${orchestrationRuns.payload}->>'workClass' IS NOT NULL`,
        ),
      )
      // By position: the same expressions, without binding them twice.
      .groupBy(sql`1`, sql`2`, sql`3`)
  );
}
