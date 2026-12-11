/**
 * Reads what Loki records for the owner's metrics export (lib/admin-metrics/
 * export is the shape). Every read stands alone: one that fails leaves its
 * figures null, it never becomes a zero.
 */
import { and, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { aiUsage } from "@/db/schema/ai-usage";
import { ocBillingGrants } from "@/db/schema/billing-grants";
import { conversationMessages, conversations } from "@/db/schema/conversations";
import { promptHistory } from "@/db/schema/prompt-history";
import { getRevenueSummary } from "@/db/queries/revenue";
import { buildExport, type AdminMetricsExport, type AdminMetricsFacts } from "./export";

const DAY = 24 * 3_600_000;

/** Accounts that sent a prompt to a project or a message to Loki since a time. */
async function activeSince(sinceDate: Date): Promise<number> {
  // As text with its type: a Date cannot go raw into a `sql` template.
  const sinceSql = sql`${sinceDate.toISOString()}::timestamptz`;
  const rows = await db.execute<{ n: number }>(sql`
    select count(*)::int as n from (
      select ${promptHistory.userId} as user_id from ${promptHistory}
        where ${promptHistory.dispatchedAt} >= ${sinceSql}
      union
      select ${conversations.userId} as user_id from ${conversationMessages}
        join ${conversations} on ${conversations.id} = ${conversationMessages.conversationId}
        where ${conversationMessages.role} = 'user' and ${conversationMessages.createdAt} >= ${sinceSql}
    ) active`);
  return Number((rows as unknown as Array<{ n: number }>)[0]?.n ?? 0);
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export async function loadAdminMetrics(input: {
  from: Date;
  to: Date;
  now?: Date;
}): Promise<AdminMetricsExport> {
  const now = input.now ?? new Date();
  const quiet = async <T>(what: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      console.error(`[admin-metrics] ${what} could not be read:`, (e as Error).message);
      return null;
    }
  };
  const inPeriod = and(gte(users.createdAt, input.from), lt(users.createdAt, input.to));
  const [active, signups, signupsPaying, revenue, calls] = await Promise.all([
    quiet("activity", async () => ({
      d1: await activeSince(new Date(now.getTime() - DAY)),
      d7: await activeSince(new Date(now.getTime() - 7 * DAY)),
      d30: await activeSince(new Date(now.getTime() - 30 * DAY)),
    })),
    quiet("sign-ups", async () => {
      const rows = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(users)
        .where(inPeriod);
      return rows[0]?.n ?? 0;
    }),
    quiet("sign-ups that pay", async () => {
      const rows = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(users)
        .where(
          and(
            inPeriod,
            // The same test as the revenue summary: a settled pass in force.
            sql`${users.plan} <> 'free'`,
            sql`exists (select 1 from ${ocBillingGrants} g where g.user_id = ${users.id} and g.expires_at > ${now.toISOString()}::timestamptz and nullif(g.amount_btc, '') is not null)`,
          ),
        );
      return rows[0]?.n ?? 0;
    }),
    quiet("revenue", () => getRevenueSummary(now)),
    quiet("AI calls", async () => {
      const rows = await db
        .select({ provider: aiUsage.provider, calls: sql<number>`sum(${aiUsage.calls})::int` })
        .from(aiUsage)
        .where(gte(aiUsage.day, dayKey(new Date(now.getTime() - 30 * DAY))))
        .groupBy(aiUsage.provider);
      return Object.fromEntries(rows.map((r) => [r.provider, r.calls]));
    }),
  ]);

  const facts: AdminMetricsFacts = {
    now,
    from: input.from,
    to: input.to,
    active,
    signups,
    signupsPaying,
    customersByPlan: revenue
      ? Object.fromEntries(revenue.byPlan.map((row) => [row.plan, row.count]))
      : null,
    mrrGross: revenue ? revenue.mrr : null,
    currency: revenue?.currency ?? "CHF",
    callsByProvider: calls,
  };
  return buildExport(facts);
}
