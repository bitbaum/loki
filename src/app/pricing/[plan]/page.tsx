import Link from "next/link";
import { notFound } from "next/navigation";
import { Check } from "lucide-react";
import type { Metadata } from "next";
import { auth } from "@/auth";
import { PublicSurface } from "@/components/public/PublicSurface";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { ReservePlanButton } from "@/components/billing/ReservePlanButton";
import { ROUTES } from "@/config/auth";
import { CHECKOUT_WAITLIST_COPY, PRICING_CURRENCY, PRICING_PLANS } from "@/config/plans";
import { OWN_MODEL_SETTINGS_PATH } from "@/lib/own-model-path";
import { planCheckout, planCheckoutPath } from "@/lib/plan-reservation";
import { getPlanReservation } from "@/db/queries/plan-reservations";

export const metadata: Metadata = { title: "Choose a plan" };

/**
 * One paid plan, up to the moment of paying.
 *
 * Everything a buyer needs before money changes hands is here: the price, what
 * it adds, and the one button. While payments are not open (no OrangeCat pass
 * for the plan, lib/oc-pay.ts) that button reserves the plan and says plainly
 * that nothing is charged; once the pass exists it pays instead — the same page.
 * A person who wants more AI today is offered the way that works today: their
 * own key.
 */
export default async function PlanCheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ plan: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const { plan: key } = await params;
  const plan = PRICING_PLANS.find((p) => p.key === key);
  if (!plan) notFound();
  const checkout = planCheckout(plan);
  if (checkout.kind === "none") notFound();

  const session = await auth();
  const userId = session?.user?.id ?? null;
  const reservation = userId ? await getPlanReservation(userId).catch(() => null) : null;
  const here = planCheckoutPath(plan.key);
  const { step } = await searchParams;

  return (
    <PublicSurface right={<PublicHeaderActions />}>
      <main className="ui-public-container py-12 sm:py-20">
        <div className="ui-public-price-card mx-auto max-w-md">
          <h1 className="ui-public-page-title">Loki {plan.name}</h1>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="ui-public-price-amount">{`${PRICING_CURRENCY} ${plan.priceMonthly}`}</span>
            <span className="text-sm text-text-secondary">/ month</span>
          </div>
          <p className="mt-3 text-sm leading-snug text-text-secondary">{plan.tagline}</p>
          <p className="mt-2 text-sm text-text-secondary">
            One month, paid in Bitcoin through OrangeCat. Renew whenever you’re ready.
          </p>

          <ul className="mt-5 flex flex-col gap-2.5">
            {plan.highlights.map((h) => (
              <li key={h} className="ui-public-price-feature">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-status-positive" aria-hidden />
                <span>{h}</span>
              </li>
            ))}
          </ul>

          <div className="mt-6 flex flex-col gap-3">
            {checkout.kind === "pay" ? (
              <a href={checkout.url} className="ui-public-cta w-full text-center">
                Pay in Bitcoin
              </a>
            ) : (
              <details open={step === "payment" || reservation?.plan === plan.key}>
                <summary className="ui-public-cta w-full cursor-pointer list-none text-center">
                  Continue to payment
                </summary>
                <div className="mt-4 flex flex-col gap-3">
                  <p className="font-medium text-text-primary">Get notified when checkout opens</p>
                  <p className="text-sm text-text-secondary">{CHECKOUT_WAITLIST_COPY}</p>
                  {userId ? (
                    <ReservePlanButton
                      plan={plan.key}
                      planName={plan.name}
                      reservedPlan={reservation?.plan ?? null}
                      reservedAt={reservation?.updatedAt.toISOString() ?? null}
                    />
                  ) : (
                    <Link
                      href={`${ROUTES.SIGN_UP}?callbackUrl=${encodeURIComponent(`${here}?step=payment`)}`}
                      className="ui-public-cta w-full text-center"
                    >
                      Create an account to reserve {plan.name}
                    </Link>
                  )}
                </div>
              </details>
            )}
          </div>
        </div>

        <p className="mx-auto mt-6 max-w-md text-center text-sm text-text-secondary">
          Want more answers today?{" "}
          <Link
            href={OWN_MODEL_SETTINGS_PATH}
            className="ui-public-link text-text-primary underline underline-offset-2"
          >
            Add your own model key
          </Link>{" "}
          — it works now, on every plan, and your provider bills you directly.
        </p>
        <p className="mx-auto mt-3 max-w-md text-center text-sm">
          <Link href="/pricing" className="ui-public-link-standalone min-h-11">
            See all plans
          </Link>
        </p>
      </main>
    </PublicSurface>
  );
}
