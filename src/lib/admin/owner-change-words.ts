/** One change the owner made in Business, as a sentence. Pure. */
import { PRICING_CURRENCY, PRICING_PLANS } from "@/config/plans";

type Terms = { priceMonthly?: unknown; engineUsd?: unknown };

export function ownerChangeWords(change: { action: string; meta: unknown }): string {
  const meta = (change.meta ?? {}) as { from?: unknown; to?: unknown; plan?: unknown };
  if (change.action === "signups")
    return meta.to === "open"
      ? "Sign-ups were opened. They were paused."
      : "Sign-ups were paused. They were open.";
  if (change.action === "listing" || change.action === "cloud_price") {
    const { title } = change.meta as { title?: unknown };
    return change.action === "listing"
      ? `“${title}” was ${meta.to === "paused" ? "paused" : "allowed again"}.`
      : `${title}: ${meta.to}. It was ${meta.from}.`;
  }
  const from = (meta.from ?? {}) as Terms;
  const to = (meta.to ?? {}) as Terms;
  const name = PRICING_PLANS.find((p) => p.key === meta.plan)?.name ?? "A plan";
  const parts = [
    ...(from.priceMonthly !== to.priceMonthly
      ? [
          `price from ${PRICING_CURRENCY} ${from.priceMonthly} to ${PRICING_CURRENCY} ${to.priceMonthly}`,
        ]
      : []),
    ...(from.engineUsd !== to.engineUsd
      ? [`AI time from $${from.engineUsd} to $${to.engineUsd}`]
      : []),
  ];
  return parts.length ? `${name}: ${parts.join(", ")}.` : `${name}: saved with no difference.`;
}
