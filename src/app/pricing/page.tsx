import Link from "next/link";
import { Check } from "lucide-react";
import type { Metadata } from "next";
import { auth } from "@/auth";
import { PublicPage } from "@/components/public/PublicPage";
import { openPlanCheckout } from "@/lib/plan-checkout";
import { planCheckoutPath } from "@/lib/plan-reservation";
import { ROUTES } from "@/config/auth";
import { APP_NAME } from "@/config/brand";
import {
  PRICING_PLANS,
  PRICING_INCLUDED,
  PRICING_CURRENCY,
  pricingBillingNote,
  PRICING_COMPARISON,
  PRICING_FAQ,
  PRICING_PROMISE,
  plansIncludeAiTime,
  saidToday,
  type PricingPlan,
} from "@/config/plans";
import { planEngineUsd } from "@/lib/plan";
import { paymentsOpen } from "@/lib/oc-pay";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { startAction } from "@/lib/public-story";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Start free. Paid plans add room for more projects and a monthly allowance of Loki answers.",
};

/**
 * Public pricing. Honest about billing state: "Pay in Bitcoin" appears only
 * when the OrangeCat pass for that plan exists (lib/oc-pay.ts); until then a
 * paid plan's button opens its own page (/pricing/<plan>), where it is
 * reserved and nothing is charged. Never a dead "Buy" button.
 */
export default async function PricingPage() {
  const session = await auth();
  const signedIn = Boolean(session?.user);
  // While sign-ups are paused nothing can be started, so nothing says "Start free".
  const open = signupsOpen();
  const start = (label: string) => (open ? { href: ROUTES.SIGN_UP, label } : startAction(false));

  async function ctaFor(plan: PricingPlan): Promise<{ href: string; label: string }> {
    if (plan.key === "free") {
      return signedIn ? { href: ROUTES.APP_HOME, label: `Open ${APP_NAME}` } : start(plan.cta);
    }
    const checkout = await openPlanCheckout(plan);
    if (checkout.kind === "pay") {
      return { href: planCheckoutPath(plan.key), label: `Get ${plan.name}` };
    }
    if (checkout.kind === "reserve") {
      return { href: planCheckoutPath(plan.key), label: `Reserve ${plan.name}` };
    }
    // Price to be announced — nothing may sell or reserve this tier yet.
    return signedIn ? { href: ROUTES.APP_HOME, label: `Open ${APP_NAME}` } : start("Start free");
  }

  // A plan with a price (Free included) gets a card; one without is
  // announced, not sold, and gets one line.
  const available = PRICING_PLANS.filter((p) => p.priceMonthly !== null);
  const ctas = new Map(
    await Promise.all(available.map(async (p) => [p.key, await ctaFor(p)] as const)),
  );
  const later = PRICING_PLANS.filter((p) => p.priceMonthly === null);

  return (
    <PublicPage
      title={
        open
          ? "Start free. Pay when you need more."
          : plansIncludeAiTime()
            ? "Free, or pay for more AI time."
            : "Free, or pay for more room."
      }
      lede={
        plansIncludeAiTime()
          ? "Free runs on the free models, and on your own key from any AI company at no markup. A paid plan adds frontier AI time in dollars, for chat and builds, capped at exactly what the plan includes."
          : "Free runs on the free models, and on your own key from any AI company at no markup. A paid plan adds more projects, more answers and more builds every month."
      }
    >
      <div data-wide>
        <div className="ui-price-grid">
          {available.map((plan) => {
            const cta = ctas.get(plan.key)!;
            return (
              <div
                key={plan.key}
                className={`ui-public-price-card${plan.featured ? " ui-public-price-card-featured" : ""}`}
              >
                <h2 className="text-lg font-semibold text-text-primary">{plan.name}</h2>

                <div className="mt-4 flex items-baseline gap-1.5">
                  {plan.priceMonthly === null ? (
                    <span className="text-lg font-semibold text-text-secondary">
                      Price to be announced
                    </span>
                  ) : (
                    <>
                      {/* The free plan is NAMED "Free", so a price of "Free" printed
                          the same word twice, one above the other (2026-10-04).
                          A number answers the question a price is there for. */}
                      <span className="ui-public-price-amount">
                        {`${PRICING_CURRENCY} ${plan.priceMonthly}`}
                      </span>
                      <span className="text-sm text-text-secondary">/ mo</span>
                    </>
                  )}
                </div>

                {/* The engine, named on the card (the way Gemini names its model):
                    the one figure that says what the money buys. */}
                <p className="mt-2 text-sm font-medium text-accent-text">
                  {planEngineUsd(plan.key) > 0
                    ? `Includes $${planEngineUsd(plan.key)} of AI time`
                    : plan.key === "free"
                      ? "Free models and your own keys"
                      : "More room, more answers, more builds"}
                </p>

                <p className="mt-3 text-sm leading-snug text-text-secondary">{plan.tagline}</p>

                <ul className="mt-5 flex flex-col gap-2.5">
                  {plan.highlights.map((h) => (
                    <li key={h} className="ui-public-price-feature">
                      <Check className="ui-public-price-check" aria-hidden />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>

                {/* mt-auto on the wrapper, so on a phone — where the cards
                    stack and their feature lists differ in length — every CTA
                    still sits on the card's bottom edge. */}
                <div className="mt-auto pt-6">
                  <Link
                    href={cta.href}
                    className={`w-full text-center ${plan.featured ? "ui-public-cta" : "ui-public-cta-ghost"}`}
                  >
                    {cta.label}
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
        {/* What happens at the limit, said before anyone pays — the promise no
            lab's pricing page makes (read 2026-12-07). */}
        <p className="mt-6 text-base font-medium text-text-primary">{PRICING_PROMISE}</p>
        <p className="mt-2 text-sm text-text-secondary">{pricingBillingNote(paymentsOpen())}</p>
      </div>

      {later.length > 0 && (
        <section id="later-plans">
          <h2>Later plans</h2>
          <dl className="ui-pp-terms">
            {later.map((plan) => (
              <div key={plan.key}>
                <dt>{plan.name} · price to be announced</dt>
                <dd>{plan.tagline}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* Row by row, numbers not adjectives; every cell computed from the plan limits. */}
      <section id="compare-plans">
        <h2 id="compare-plans-title">Plan by plan</h2>
        {/* A region that scrolls sideways on a phone must be reachable with
            the keyboard too (the baseline's accessibility scan, 10 Dec 2026). */}
        <div
          data-wide
          className="overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-labelledby="compare-plans-title"
        >
          <table className="w-full min-w-xl text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-text-secondary">
                <th scope="col" className="py-3 pr-4 font-medium">
                  <span className="sr-only">What</span>
                </th>
                {PRICING_PLANS.map((p) => (
                  <th key={p.key} scope="col" className="py-3 pr-4 font-semibold text-text-primary">
                    {p.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PRICING_COMPARISON.filter(saidToday).map((row) => (
                <tr key={row.label} className="border-b border-border-subtle">
                  <th scope="row" className="py-3 pr-4 font-medium text-text-primary">
                    {row.label}
                  </th>
                  {PRICING_PLANS.map((p) => (
                    <td key={p.key} className="py-3 pr-4 text-text-secondary">
                      {row.values[p.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Every plan includes everything — stated once, honestly, rather than
          faked as per-tier gates the product doesn't enforce. */}
      <section id="every-plan">
        <h2>Every plan includes</h2>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-wide>
          {PRICING_INCLUDED.map((item) => (
            <li key={item} className="ui-public-price-feature">
              <Check className="ui-public-price-check" aria-hidden />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Not plans, and said so — the way Heidi's page ends (fragheidi.ch/plans). */}
      <section id="other-ways">
        <h2>Other ways to run Loki</h2>
        <ul className="ui-pp-points" data-wide>
          <li>
            <h3>Your own key · CHF 0 to Loki</h3>
            <p>
              Anthropic, OpenAI, xAI, Google, OpenRouter, Mistral, DeepSeek and more, on any plan,
              Free included. The AI company bills you directly; Loki adds nothing on top.
            </p>
          </li>
          <li>
            <h3>Teams and organisations</h3>
            <p>
              Passes for a whole team, and a pilot for your field.{" "}
              <Link href="/support" className="ui-public-link">
                Talk to us
              </Link>
            </p>
          </li>
        </ul>
      </section>

      <section id="questions">
        <h2>Questions</h2>
        <div className="ui-pp-folds">
          {PRICING_FAQ.filter(saidToday).map((item) => (
            <details key={item.q}>
              <summary>{item.q}</summary>
              <div>
                <p>{item.a}</p>
              </div>
            </details>
          ))}
        </div>
      </section>
    </PublicPage>
  );
}
