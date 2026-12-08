import type { Directive } from "@bitbaum/ai-kit/grounding";
import { PRICING_CURRENCY, PRICING_FAQ, PRICING_PLANS, PRICING_PROMISE } from "@/config/plans";
import { approxFrontierAnswers, planEngineUsd } from "@/lib/plan";
import { paymentsOpen } from "@/lib/oc-pay";

/**
 * Loki's own plans and prices, as a computed answer the chat may cite.
 *
 * Asked on 2026-12-08 to announce the paid plans, Loki answered "I found no
 * record of plan tiers, prices or how much engine time each plan includes":
 * the pricing page reads src/config/plans.ts, the chat only ever read the
 * person's own records. So a question about Loki's plans now carries them,
 * from the same source the page renders, with whether checkout is open.
 */
const ABOUT_PLANS =
  /\b(plans?|pricing|prices?|cost|subscri\w*|engine time|paid|pay(ing)?|upgrade|tiers?|pass(es)?)\b/i;

export function asksAboutLokiPlans(message: string): boolean {
  return ABOUT_PLANS.test(message);
}

export function lokiPlansDirective(open = paymentsOpen()): Directive {
  const lines = PRICING_PLANS.map((p) => {
    const price =
      p.priceMonthly === null
        ? "price not announced"
        : p.priceMonthly === 0
          ? "free"
          : `${PRICING_CURRENCY} ${p.priceMonthly} a month`;
    const usd = planEngineUsd(p.key);
    const engine =
      usd > 0
        ? `; includes $${usd} of frontier engine time a month (about ${approxFrontierAnswers(usd).toLocaleString("en-US")} Sonnet-class answers)`
        : "";
    return `${p.name}: ${price}${engine}. ${p.tagline}`;
  });
  return {
    question: "Loki's own plans and prices",
    answer: [
      ...lines,
      `Promise: ${PRICING_PROMISE}`,
      ...PRICING_FAQ.slice(0, 3).map((f) => `${f.q} ${f.a}`),
      open
        ? "Checkout is open: a plan can be bought on OrangeCat now."
        : "Checkout is not open yet: a plan can be reserved, and nothing is charged until checkout opens.",
    ],
    method: "Read from Loki's pricing configuration, the same source /pricing renders.",
  };
}
