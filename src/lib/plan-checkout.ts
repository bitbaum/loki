import type { PricingPlan } from "@/config/plans";
import type { Plan } from "@/db/schema/users";
import { planCheckout, type PlanCheckout } from "@/lib/plan-reservation";

/**
 * What a plan's button does right now. Server only: it reads
 * the prepaid balance. A plan whose AI time cannot be given
 * today (the prepaid balance is too low) is reserved, not sold: nobody pays
 * for something that would then be refused.
 */
export async function openPlanCheckout(
  plan: PricingPlan,
  canDeliver: (plan: Plan) => Promise<boolean> = async (p) =>
    (await import("@/lib/plan-engine/grant")).planCanBeDelivered(p),
): Promise<PlanCheckout> {
  const checkout = planCheckout(plan);
  if (checkout.kind !== "pay") return checkout;
  return (await canDeliver(plan.key).catch(() => false)) ? checkout : { kind: "reserve" };
}
