/**
 * What a run's tokens cost, in USD at list prices.
 *
 * The prices are the shared package's (`@bitbaum/ai-kit`, `PRICE_LIST`): every
 * row read from the vendor's own page with the day beside it, and the fleet's
 * daily check goes red when a page was not read for 45 days. Loki types no
 * price of its own. It did until 2026-12-31 (`src/config/model-pricing.ts`),
 * matched by a part of the model id, and nothing watched that table: every
 * `claude-sonnet-5…` was $3 and $15 per million tokens where the page said $2
 * and $10, every `claude-opus-5…` $5 and $25 where Opus 5.5 and 5.6 are $4 and
 * $20, and a cache read a tenth of the input price for every model, where it
 * is a twentieth on those and a fortieth on Fable 5.2.
 * `scripts/test/no-own-price-table.ts` keeps a second table from coming back.
 *
 * Fleet agents usually run on a subscription, so the figure is an ESTIMATE of
 * what the work would have cost at API prices: a comparable unit of spend, not
 * an invoice. A transcript does not say which prompt cache a write went to,
 * so cache writes count at the five-minute price.
 *
 * A model the package does not price keeps its TOKENS; it adds no dollars and
 * is named in `unpricedModels`. Never a guess, and never zero as a cost.
 */
import { costOfUsage } from "@bitbaum/ai-kit";
import type { UsageTotals } from "@/lib/usage/claude-transcript-usage";

export type PricedUsage = {
  /** Estimated USD across the priced models; null when NONE could be priced. */
  costUsd: number | null;
  /** Model ids that used tokens and have no price in the package. */
  unpricedModels: string[];
};

export function priceUsage(models: Record<string, UsageTotals>): PricedUsage {
  let cost = 0;
  let pricedAny = false;
  const unpricedModels: string[] = [];
  for (const [modelId, t] of Object.entries(models)) {
    const usd = costOfUsage(modelId, t);
    if (usd === null) {
      // "unknown" appears when a transcript line has usage but no model id:
      // only worth flagging when it actually carried tokens.
      if (t.input + t.output + t.cacheRead + t.cacheWrite > 0) unpricedModels.push(modelId);
      continue;
    }
    pricedAny = true;
    cost += usd;
  }
  return { costUsd: pricedAny ? Math.round(cost * 10_000) / 10_000 : null, unpricedModels };
}
