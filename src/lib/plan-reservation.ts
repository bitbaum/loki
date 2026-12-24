import { PRICING_PLANS, type PricingPlan } from "@/config/plans";
import { orangeCatPayUrl } from "@/lib/oc-pay";
import type { Plan } from "@/db/schema/users";

/**
 * Which paid plans can be reserved, and what a plan's button does now.
 *
 * A plan is reservable when it has a price and is not free. It is BUYABLE
 * only when its OrangeCat pass exists (lib/oc-pay.ts) — then the button pays
 * instead of reserving, and nothing else in the flow changes.
 */
export function reservablePlan(key: string): Plan | null {
  const p = PRICING_PLANS.find((x) => x.key === key);
  return p && p.priceMonthly !== null && p.priceMonthly > 0 ? p.key : null;
}

/** The page a paid plan's button opens: where it is reserved, or paid once payments open. */
export function planCheckoutPath(plan: Plan): string {
  return `/pricing/${plan}`;
}

export type PlanCheckout = { kind: "pay"; url: string } | { kind: "reserve" } | { kind: "none" };

/** What a plan's button does, by its price and address alone. Pages ask openPlanCheckout. */
export function planCheckout(plan: PricingPlan): PlanCheckout {
  if (!reservablePlan(plan.key)) return { kind: "none" };
  const url = orangeCatPayUrl(plan.key);
  return url ? { kind: "pay", url } : { kind: "reserve" };
}

/**
 * What a plan's button does right now. A plan whose AI time cannot be given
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
