import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { alerts } from "@/db/schema";
import { guardSinkRow } from "@/lib/secret-redact";

/**
 * One alert per report (2026-12-04). The old `new_feedback` alert was ONE row
 * per user, rewritten in place with the latest text: it kept its first date
 * (10 Sep), named no project, and so a report that arrived this morning did
 * not look new. Now every waiting report has its own row, dated when it
 * arrived, naming its project. The bell does not list them (isBellAlert);
 * Home's list is where they are acted on.
 */
export async function raiseReportAlert(input: {
  userId: string;
  feedbackId: string;
  projectName: string;
  excerpt: string;
  inboxPath: string;
}): Promise<void> {
  const [open] = await db
    .select({ id: alerts.id })
    .from(alerts)
    .where(
      and(
        eq(alerts.userId, input.userId),
        eq(alerts.type, "new_feedback"),
        eq(alerts.dismissed, false),
        sql`${alerts.metadata}->>'feedbackId' = ${input.feedbackId}`,
      ),
    )
    .limit(1);
  if (open) return;
  await db.insert(alerts).values(
    guardSinkRow("alerts", {
      userId: input.userId,
      type: "new_feedback",
      severity: "info",
      title: `${input.projectName}: ${input.excerpt}`.slice(0, 200),
      description: null,
      actionUrl: input.inboxPath,
      metadata: { feedbackId: input.feedbackId },
    }),
  );
}
