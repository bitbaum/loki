import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { alerts, siteFeedback } from "@/db/schema";
import { FEEDBACK_STATUS } from "@/lib/constants/statuses";

/** Alert type for a waiting report — must match config/alert-types.ts. */
const ALERT_TYPE = "new_feedback";

/**
 * Keep the per-report alerts honest (db/queries/report-alerts.ts): a report's
 * row closes when nobody is waiting on it any more (approved, declined,
 * resolved, archived), and the old one-row-per-user summary — which kept its
 * first date and named no project — is retired. Runs on the 15-minute cron.
 */
export async function syncFeedbackAlerts(): Promise<{ synced: number; cleared: number }> {
  const open = await db
    .select({ id: alerts.id, metadata: alerts.metadata })
    .from(alerts)
    .where(and(eq(alerts.type, ALERT_TYPE), eq(alerts.dismissed, false)));
  const ids = open
    .map((a) => (a.metadata as { feedbackId?: string } | null)?.feedbackId)
    .filter((v): v is string => Boolean(v));
  const rows = ids.length
    ? await db
        .select({ id: siteFeedback.id, status: siteFeedback.status })
        .from(siteFeedback)
        .where(inArray(siteFeedback.id, ids))
    : [];
  const waiting = new Set(rows.filter((r) => r.status === FEEDBACK_STATUS.NEW).map((r) => r.id));
  const close = open
    .filter((a) => {
      const id = (a.metadata as { feedbackId?: string } | null)?.feedbackId;
      return !id || !waiting.has(id);
    })
    .map((a) => a.id);
  if (close.length > 0) {
    await db
      .update(alerts)
      .set({ dismissed: true, dismissedAt: new Date() })
      .where(inArray(alerts.id, close));
  }
  return { synced: open.length - close.length, cleared: close.length };
}
