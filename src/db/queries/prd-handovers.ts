import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { prdHandovers, type HandoverTool, type PrdHandoverRow } from "@/db/schema";

const open = and(isNull(prdHandovers.withdrawnAt), isNull(prdHandovers.doneAt));

export async function listOpenHandovers(): Promise<PrdHandoverRow[]> {
  return db.select().from(prdHandovers).where(open).orderBy(prdHandovers.createdAt).limit(200);
}

/** The newest hand-over of a project's plan, open or not. */
export async function latestHandover(
  projectId: string,
  slug: string,
): Promise<PrdHandoverRow | null> {
  const [row] = await db
    .select()
    .from(prdHandovers)
    .where(and(eq(prdHandovers.projectId, projectId), eq(prdHandovers.slug, slug)))
    .orderBy(desc(prdHandovers.createdAt))
    .limit(1);
  return row ?? null;
}

/** The yes. Null when this plan is handed over already. */
export async function openHandover(v: {
  userId: string;
  projectId: string;
  slug: string;
  version: string | null;
  versionWhen: string | null;
  tool: HandoverTool | null;
  told: string[];
}): Promise<PrdHandoverRow | null> {
  const [row] = await db.insert(prdHandovers).values(v).onConflictDoNothing().returning();
  return row ?? null;
}

export async function withdrawHandover(w: {
  userId: string;
  projectId: string;
  slug: string;
}): Promise<boolean> {
  const rows = await db
    .update(prdHandovers)
    .set({ withdrawnAt: new Date() })
    .where(
      and(
        eq(prdHandovers.userId, w.userId),
        eq(prdHandovers.projectId, w.projectId),
        eq(prdHandovers.slug, w.slug),
        open,
      ),
    )
    .returning({ id: prdHandovers.id });
  return rows.length > 0;
}

/**
 * Takes the turn to look at one hand-over: false when another look began less
 * than a minute ago, so two of them never start the same item twice.
 */
export async function claimHandover(id: string, now: Date): Promise<PrdHandoverRow | null> {
  const [row] = await db
    .update(prdHandovers)
    .set({ lookedAt: now })
    .where(
      and(
        eq(prdHandovers.id, id),
        open,
        or(
          isNull(prdHandovers.lookedAt),
          lt(prdHandovers.lookedAt, new Date(now.getTime() - 60_000)),
        ),
      ),
    )
    .returning();
  return row ?? null;
}

export async function updateHandover(
  id: string,
  patch: Partial<Pick<PrdHandoverRow, "attempts" | "told" | "nowText" | "doneAt">>,
): Promise<void> {
  await db.update(prdHandovers).set(patch).where(eq(prdHandovers.id, id));
}

/** Still wanted? Asked again right before a session is started. */
export async function handoverStands(id: string): Promise<boolean> {
  const [row] = await db
    .select({ id: prdHandovers.id })
    .from(prdHandovers)
    .where(and(eq(prdHandovers.id, id), open))
    .limit(1);
  return Boolean(row);
}
