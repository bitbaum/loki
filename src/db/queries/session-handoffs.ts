import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agentMessages as m } from "@/db/schema/agent-messages";
import { getLatestRunForProjectKey } from "@/db/queries/orchestration-runs";
import {
  HANDOFF_MESSAGE_TYPE,
  handoffAuthor,
  handoffMessageId,
  handoffRow,
  parseHandoff,
  type HandoffReport,
  type SessionHandoffEntry,
} from "@/lib/session-handoff-log";

/**
 * Keep one session handoff with its author. Runners push the same handoff on
 * every heartbeat, so the usual call is one indexed look that finds it kept.
 */
export async function keepSessionHandoff(
  userId: string,
  report: HandoffReport & { at: Date; activeAgents?: readonly string[] | null },
): Promise<void> {
  if (!report.done?.trim() && !report.next?.trim()) return;
  const [known] = await db
    .select({ id: m.id })
    .from(m)
    .where(and(eq(m.userId, userId), eq(m.msgId, handoffMessageId(report))))
    .limit(1);
  if (known) return;
  const run = await getLatestRunForProjectKey(userId, report.tab).catch(() => null);
  const author = handoffAuthor({ at: report.at, activeAgents: report.activeAgents, run });
  const row = handoffRow(userId, report, author, report.at);
  if (!row) return;
  await db
    .insert(m)
    .values(row)
    .onConflictDoNothing({ target: [m.userId, m.msgId] });
}

/** A project's kept handoffs, newest first. `keys`: projectStateKeys. */
export async function listSessionHandoffs(
  userId: string,
  keys: string[],
  limit = 10,
): Promise<SessionHandoffEntry[]> {
  if (keys.length === 0) return [];
  const rows = await db
    .select({ body: m.body, ts: m.ts })
    .from(m)
    .where(and(eq(m.userId, userId), eq(m.type, HANDOFF_MESSAGE_TYPE), inArray(m.re, keys)))
    .orderBy(desc(m.ts))
    .limit(limit);
  return rows.map(parseHandoff).filter((entry) => entry !== null);
}
