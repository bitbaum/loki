/**
 * Loki's business model, written from its sources (redesign PRD 8.2, 9.2
 * point 2, 9.4 point 1 "thinking, not copying"). The PRD's own text for
 * this carries typed figures that had gone out of date within weeks
 * (docs/walks/2026-12-redesign/R16.2). So nothing here is typed twice: the
 * words are the ones Pricing shows, the plans are Pricing's, the state of
 * paying is read from its switch, and the costs, the checks and break-even
 * come from the financial model. Change a price or a sentence where it
 * lives and this changes with it.
 *
 * Pure: it is given what was loaded.
 */
import { PRICING_PLANS, PRICING_PROMISE, pricingBillingNote } from "@/config/plans";
import type { LoadedBusinessModel } from "@/lib/admin/business-model";
import type { DeckFigure } from "@/lib/business/deck";
import { buildWriteup, type WriteupSection } from "@/lib/business/writeup";

export function lokiWriteup(input: {
  figures: Readonly<Record<string, DeckFigure>>;
  finance: LoadedBusinessModel;
  paymentsOpen: boolean;
}): WriteupSection[] {
  const { figures, finance } = input;
  const pick = (...keys: string[]) =>
    keys.map((k) => figures[k]).filter((f): f is DeckFigure => Boolean(f));
  const paid = PRICING_PLANS.filter((p) => (p.priceMonthly ?? 0) > 0);

  const checks =
    finance.state !== "ready"
      ? "The checks have not run here: the financial model's inputs are not on this server."
      : finance.checks.every((c) => c.ok)
        ? `All ${finance.checks.length} checks of the financial model pass.`
        : `${finance.checks.filter((c) => !c.ok).length} of ${finance.checks.length} checks of the financial model fail: ${finance.checks
            .filter((c) => !c.ok)
            .map((c) => c.message)
            .join("; ")}.`;

  return buildWriteup({
    "charge-for": {
      paragraphs: [PRICING_PROMISE],
      figures: paid.flatMap((p) => pick(`price.${p.key}`, `ai.${p.key}`)),
    },
    "how-we-charge": {
      paragraphs: [
        pricingBillingNote(input.paymentsOpen),
        input.paymentsOpen
          ? "Paying is switched on on this server."
          : "Paying is switched off on this server: a paid plan can be reserved, and nobody is charged.",
        "A plan can also be granted by hand, under Plans and revenue. A granted plan brings in nothing and is not counted as paying.",
      ],
    },
    costs: {
      paragraphs: [checks],
      figures: pick("costs.monthly", "sale.costs.most"),
    },
    sustainable: {
      paragraphs: [
        "What follows is read now. Each break-even figure is the sales of that plan alone that would cover the known monthly costs.",
      ],
      figures: pick("accounts.paying", "revenue.monthly", ...paid.map((p) => `breakeven.${p.key}`)),
    },
    "who-buys": {
      paragraphs: PRICING_PLANS.map((p) => `${p.name}: ${p.tagline}`),
    },
  });
}
