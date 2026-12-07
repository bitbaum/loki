import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { actionRateLimits } from "@/db/schema";

/** The start of the fixed window `now` falls in. */
export function actionWindowStart(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/**
 * Count one attempt at `key` in the current fixed window, across every app
 * process. True while within `limit`. Old windows of the same key are cleared
 * on the way, so the table stays a handful of rows per active account.
 */
export async function hitActionRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: Date = new Date(),
): Promise<boolean> {
  const windowStart = actionWindowStart(now, windowMs);
  await db
    .delete(actionRateLimits)
    .where(
      and(
        eq(actionRateLimits.key, key),
        lt(actionRateLimits.windowStart, new Date(now.getTime() - 86_400_000)),
      ),
    );
  const [row] = await db
    .insert(actionRateLimits)
    .values({ key, windowStart, hits: 1 })
    .onConflictDoUpdate({
      target: [actionRateLimits.key, actionRateLimits.windowStart],
      set: { hits: sql`${actionRateLimits.hits} + 1` },
    })
    .returning({ hits: actionRateLimits.hits });
  return (row?.hits ?? 1) <= limit;
}
