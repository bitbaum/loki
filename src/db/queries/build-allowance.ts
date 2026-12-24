import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { orchestrationRuns } from "@/db/schema";

/** The first instant of `now`'s UTC month. */
export function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

const engineIs = (engine: string) => sql`${orchestrationRuns.payload}->>'engine' = ${engine}`;

/** Runs this account opened on `engine`, since `since` (ever, when omitted). */
export async function countRunsOnEngine(
  userId: string,
  engine: string,
  since?: Date,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(orchestrationRuns)
    .where(
      and(
        eq(orchestrationRuns.userId, userId),
        engineIs(engine),
        ...(since ? [gte(orchestrationRuns.startedAt, since)] : []),
      ),
    );
  return row?.n ?? 0;
}
