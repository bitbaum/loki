import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { controlAuditEvents } from "@/db/schema/control-audit-events";
import { planSettings, serverSwitches } from "@/db/schema/owner-settings";
import type { Plan } from "@/db/schema/users";
import type { PlanChange } from "@/lib/owner-settings/live";

const SIGNUPS = "signups";
/** The kind of record every change here leaves, with the old and the new value. */
const OWNER_CHANGE = "owner_change";

/** The owner's choice about sign-ups, or null when none was made. */
export async function readSignupsSwitch(): Promise<boolean | null> {
  const [row] = await db
    .select({ isOn: serverSwitches.isOn })
    .from(serverSwitches)
    .where(eq(serverSwitches.name, SIGNUPS))
    .limit(1);
  return row?.isOn ?? null;
}

/** Open or pause sign-ups, and write down who did and what it was before. */
export async function saveSignupsSwitch(userId: string, isOn: boolean, was: boolean) {
  await db.transaction(async (tx) => {
    const change = { isOn, changedBy: userId, changedAt: new Date() };
    await tx
      .insert(serverSwitches)
      .values({ name: SIGNUPS, ...change })
      .onConflictDoUpdate({ target: serverSwitches.name, set: change });
    await tx.insert(controlAuditEvents).values({
      userId,
      event: OWNER_CHANGE,
      source: "business",
      action: SIGNUPS,
      meta: { from: was ? "open" : "paused", to: isOn ? "open" : "paused" },
    });
  });
}

/** What is in force for each plan the owner changed: its newest row. */
export async function readPlanChanges(): Promise<Partial<Record<Plan, PlanChange>>> {
  const rows = await db
    .selectDistinctOn([planSettings.plan], {
      plan: planSettings.plan,
      priceMonthly: planSettings.priceMonthly,
      engineUsd: planSettings.engineUsd,
    })
    .from(planSettings)
    .orderBy(planSettings.plan, desc(planSettings.createdAt));
  return Object.fromEntries(
    rows.map(({ plan, priceMonthly, engineUsd }) => [plan, { priceMonthly, engineUsd }]),
  );
}

/** What was in force for a plan before its newest change; null when it was never changed. */
export async function planChangeBefore(plan: Plan): Promise<PlanChange | null> {
  const rows = await db
    .select({ priceMonthly: planSettings.priceMonthly, engineUsd: planSettings.engineUsd })
    .from(planSettings)
    .where(eq(planSettings.plan, plan))
    .orderBy(desc(planSettings.createdAt))
    .limit(2);
  if (rows.length === 0) return null;
  return rows[1] ?? { priceMonthly: null, engineUsd: null };
}

export type PlanTerms = { priceMonthly: number; engineUsd: number };

export async function savePlanChange(input: {
  userId: string;
  plan: Plan;
  change: PlanChange;
  from: PlanTerms;
  to: PlanTerms;
}): Promise<void> {
  const { userId, plan, change, from, to } = input;
  await db.transaction(async (tx) => {
    await tx.insert(planSettings).values({ plan, ...change, createdBy: userId });
    await tx.insert(controlAuditEvents).values({
      userId,
      event: OWNER_CHANGE,
      source: "business",
      action: "plan",
      meta: { plan, from, to },
    });
  });
}

/** The owner's own changes, newest first. */
export async function listOwnerChanges(userId: string, limit = 10) {
  return db
    .select({
      id: controlAuditEvents.id,
      action: controlAuditEvents.action,
      meta: controlAuditEvents.meta,
      at: controlAuditEvents.createdAt,
    })
    .from(controlAuditEvents)
    .where(and(eq(controlAuditEvents.userId, userId), eq(controlAuditEvents.event, OWNER_CHANGE)))
    .orderBy(desc(controlAuditEvents.createdAt))
    .limit(limit);
}
