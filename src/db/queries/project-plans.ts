import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { projectPlans, type ProjectPlanRow } from "@/db/schema";

type Where = { userId: string; projectId: string };

export async function getProjectPlan(w: Where): Promise<ProjectPlanRow | null> {
  const [row] = await db
    .select()
    .from(projectPlans)
    .where(and(eq(projectPlans.userId, w.userId), eq(projectPlans.projectId, w.projectId)))
    .limit(1);
  return row ?? null;
}

/** Keep the drawn plan; drawing again replaces the one before. */
export async function saveProjectPlan(
  w: Where & { brief: string; walkthrough: unknown },
): Promise<void> {
  await db
    .insert(projectPlans)
    .values(w)
    .onConflictDoUpdate({
      target: [projectPlans.userId, projectPlans.projectId],
      set: { brief: w.brief, walkthrough: w.walkthrough, updatedAt: new Date() },
    });
}
