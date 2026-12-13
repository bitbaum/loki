import { db } from "@/db";
import { alerts } from "@/db/schema";
import type { Alert } from "@/db/schema/alerts";
import { and, desc, eq, sql } from "drizzle-orm";
import { guardSinkRow } from "@/lib/secret-redact";

/**
 * Storage for the notify gateway (lib/notify/deliver.ts). A notice is an
 * `alerts` row — so everything any bot said is in the list on /today or
 * /system whether or not it reached the phone — with the gateway's own facts in
 * metadata: source, key, how many times it was delivered and when.
 */
export type NoticeMeta = {
  source: string;
  key?: string;
  urgency?: string;
  actions?: { label: string; url: string }[];
  /** Times this key went to Telegram. */
  delivered?: number;
  /** Epoch ms of the last delivery to Telegram. */
  deliveredAt?: number;
  /** Times the same key was raised at all (including held ones). */
  seen?: number;
  /**
   * Epoch ms the key was last raised. The row's own creation time is the
   * FIRST time: a line repeated for three days is one row made three days
   * ago, and only this says it was said again just now.
   */
  lastSeenAt?: number;
  /** Why the last occurrence did not go out, when it did not. */
  heldBecause?: string;
  /** "decision" / "signin": outside the daily caps (lib/notify/policy.ts). */
  class?: string;
  /** Written at insert by the new code only: this notice waits to be delivered
   *  and is retried until it is. Rows from before have no marker, so the retry
   *  can never re-send an old one. */
  pending?: boolean;
  /** Epoch ms: do not retry before this (the cap frees, the night ends). */
  retryAt?: number;
  /** The site_feedback row a decision notice is about. */
  feedbackId?: string;
  /** Sign-ins folded into this notice. */
  burst?: number;
  /** Which channels this decision notice reached (telegram / email / push). */
  reached?: string[];
  /** Epoch ms of the last retry. */
  retriedAt?: number;
};

/** The open row for this user/type/key, if any. */
export async function findOpenNotice(
  userId: string,
  type: string,
  key: string,
): Promise<Alert | null> {
  const [row] = await db
    .select()
    .from(alerts)
    .where(
      and(
        eq(alerts.userId, userId),
        eq(alerts.type, type),
        eq(alerts.dismissed, false),
        sql`${alerts.metadata}->>'key' = ${key}`,
      ),
    )
    .orderBy(desc(alerts.createdAt))
    .limit(1);
  return row ?? null;
}

/** Deliveries counted toward the daily caps: decisions and sign-ins are not. */
const COUNTED = sql`coalesce(${alerts.metadata}->>'class', '') not in ('decision', 'signin')`;

/** Deliveries to Telegram since `since`, optionally from one source. Decision and sign-in notices do not count. */
export async function countDeliveries(
  userId: string,
  since: Date,
  source?: string,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(alerts)
    .where(
      and(
        eq(alerts.userId, userId),
        sql`(${alerts.metadata}->>'deliveredAt')::bigint >= ${since.getTime()}`,
        source ? sql`${alerts.metadata}->>'source' = ${source}` : undefined,
        COUNTED,
      ),
    );
  return row?.n ?? 0;
}

/** Decision notices delivered since `since` (their own safety cap). */
export async function countDecisionDeliveries(userId: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(alerts)
    .where(
      and(
        eq(alerts.userId, userId),
        sql`(${alerts.metadata}->>'deliveredAt')::bigint >= ${since.getTime()}`,
        sql`${alerts.metadata}->>'class' = 'decision'`,
      ),
    );
  return row?.n ?? 0;
}

/**
 * Decision notices still waiting to go out: written by the new code
 * (`pending` marker), never delivered, not seen on Home as dismissed-by-hand.
 * The marker is what keeps every notice from before this code out of the
 * retry. `limit` bounds one cron tick.
 */
export async function findPendingDecisionNotices(limit = 50): Promise<Alert[]> {
  return db
    .select()
    .from(alerts)
    .where(
      and(
        sql`${alerts.metadata}->>'class' = 'decision'`,
        sql`${alerts.metadata}->>'pending' = 'true'`,
        sql`${alerts.metadata}->>'deliveredAt' is null`,
      ),
    )
    .orderBy(alerts.createdAt)
    .limit(limit);
}

export async function insertNotice(row: typeof alerts.$inferInsert): Promise<Alert | null> {
  const [created] = await db.insert(alerts).values(guardSinkRow("alerts", row)).returning();
  return created ?? null;
}

export async function updateNotice(
  id: string,
  patch: Partial<Pick<Alert, "title" | "description" | "severity" | "actionUrl" | "metadata">>,
): Promise<void> {
  await db.update(alerts).set(guardSinkRow("alerts", patch)).where(eq(alerts.id, id));
}

/** Close the open notice for a key — the incident is over, the next one is news. */
export async function closeNotice(userId: string, type: string, key: string): Promise<number> {
  const rows = await db
    .update(alerts)
    .set({ dismissed: true, dismissedAt: new Date() })
    .where(
      and(
        eq(alerts.userId, userId),
        eq(alerts.type, type),
        eq(alerts.dismissed, false),
        sql`${alerts.metadata}->>'key' = ${key}`,
      ),
    )
    .returning({ id: alerts.id });
  return rows.length;
}

/** Merge facts into a notice's metadata without reading it first. */
export async function mergeNoticeMeta(id: string, patch: Partial<NoticeMeta>): Promise<void> {
  await db
    .update(alerts)
    .set({
      metadata: sql`coalesce(${alerts.metadata}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb`,
    })
    .where(eq(alerts.id, id));
}
