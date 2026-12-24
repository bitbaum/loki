import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { controlAuditEvents } from "@/db/schema/control-audit-events";
import { getOrchestrationRunById } from "@/db/queries/orchestration-runs";

const EVENT = "improve_app";

export type ImproveRun = { runId: string; href: string; startedAt: Date; open: boolean };

/** The newest run that improves this app, and whether it is still going. */
export async function latestImproveRun(
  userId: string,
  project: string,
): Promise<ImproveRun | null> {
  const [row] = await db
    .select({ meta: controlAuditEvents.meta, at: controlAuditEvents.createdAt })
    .from(controlAuditEvents)
    .where(
      and(
        eq(controlAuditEvents.userId, userId),
        eq(controlAuditEvents.event, EVENT),
        eq(controlAuditEvents.projectKey, project),
      ),
    )
    .orderBy(desc(controlAuditEvents.createdAt))
    .limit(1);
  const meta = (row?.meta ?? {}) as { runId?: unknown; href?: unknown };
  if (!row || typeof meta.runId !== "string" || typeof meta.href !== "string") return null;
  const run = await getOrchestrationRunById(userId, meta.runId);
  return {
    runId: meta.runId,
    href: meta.href,
    startedAt: row.at,
    open: Boolean(run && !run.finishedAt),
  };
}

/** Throws when it cannot be written: without this row a second press would start a second run. */
export async function recordImproveRun(input: {
  userId: string;
  project: string;
  runId: string;
  href: string;
}): Promise<void> {
  await db.insert(controlAuditEvents).values({
    userId: input.userId,
    projectKey: input.project,
    event: EVENT,
    source: "business",
    action: "started",
    reason: "Improve this app",
    meta: { runId: input.runId, href: input.href },
  });
}
