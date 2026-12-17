import { getUserById } from "@/db/queries/users";
import { listOwnModels } from "@/db/queries/user-model-keys";
import { isOperator } from "@/lib/auth/operator";
import { PLAN_VENDOR_ID } from "@/config/model-vendors";
import type { PlanFacts } from "@/lib/plan-badge";

/**
 * The signed-in person's plan facts, read for the shell's badge
 * (lib/plan-badge.ts says what they mean). Null when the account is gone.
 */
export async function readPlanFacts(userId: string): Promise<PlanFacts | null> {
  const [user, models, operator] = await Promise.all([
    getUserById(userId),
    listOwnModels(userId).catch(() => []),
    isOperator(userId),
  ]);
  if (!user) return null;
  return {
    plan: user.plan,
    planStatus: user.planStatus ?? null,
    planExpiresAt: user.planExpiresAt ? user.planExpiresAt.toISOString() : null,
    // The plan's own capped key is stored beside the person's keys; it is the
    // plan, not a key they brought.
    ownKey: models.some((m) => m.vendor !== PLAN_VENDOR_ID),
    operator,
  };
}
