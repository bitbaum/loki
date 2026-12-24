import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { planReservations, type PlanReservation } from "@/db/schema/plan-reservations";
import { users, type Plan } from "@/db/schema/users";

/** Reserve (or switch) the person's plan. One row per person. */
export async function reservePlan(userId: string, plan: Plan): Promise<PlanReservation> {
  const [row] = await db
    .insert(planReservations)
    .values({ userId, plan })
    .onConflictDoUpdate({
      target: planReservations.userId,
      // Another plan is another promise: they are told when that one opens.
      set: {
        plan,
        updatedAt: new Date(),
        toldOpenAt: sql`case when ${planReservations.plan} = ${plan} then ${planReservations.toldOpenAt} else null end`,
      },
    })
    .returning();
  return row!;
}

export async function cancelPlanReservation(userId: string): Promise<void> {
  await db.delete(planReservations).where(eq(planReservations.userId, userId));
}

export async function getPlanReservation(userId: string): Promise<PlanReservation | null> {
  const [row] = await db
    .select()
    .from(planReservations)
    .where(eq(planReservations.userId, userId))
    .limit(1);
  return row ?? null;
}

/** How many people are waiting on each plan — the founder's demand signal. */
export async function countPlanReservations(): Promise<Array<{ plan: Plan; count: number }>> {
  return db
    .select({ plan: planReservations.plan, count: sql<number>`count(*)::int` })
    .from(planReservations)
    .groupBy(planReservations.plan);
}

/** Everyone not yet told that their plan can be paid for. */
export async function listUntoldReservations() {
  return db
    .select({
      id: planReservations.id,
      userId: planReservations.userId,
      plan: planReservations.plan,
      email: users.email,
    })
    .from(planReservations)
    .innerJoin(users, eq(users.id, planReservations.userId))
    .where(isNull(planReservations.toldOpenAt));
}

/** Take the one "it is open" mail for a reservation, or false when it was taken. */
export async function claimOpenedReservation(id: string): Promise<boolean> {
  const rows = await db
    .update(planReservations)
    .set({ toldOpenAt: new Date() })
    .where(and(eq(planReservations.id, id), isNull(planReservations.toldOpenAt)))
    .returning({ id: planReservations.id });
  return rows.length > 0;
}
