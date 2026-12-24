import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { auth } from "@/auth";
import { PublicPage } from "@/components/public/PublicPage";
import { ReservePlanButton } from "@/components/billing/ReservePlanButton";
import { ROUTES } from "@/config/auth";
import { PRICING_COMPARISON, PRICING_CURRENCY, PRICING_PLANS, saidToday } from "@/config/plans";
import { OWN_MODEL_SETTINGS_PATH } from "@/lib/own-model-path";
import { openPlanCheckout } from "@/lib/plan-checkout";
import { planCheckoutPath } from "@/lib/plan-reservation";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { startAction } from "@/lib/public-story";
import { ConnectToPayButton } from "@/components/billing/ConnectToPayButton";
import { getUserById } from "@/db/queries/users";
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
export default async function PlanCheckoutPage({ params }: { params: Promise<{ plan: string }> }) {
  const { plan: key } = await params;
  const plan = PRICING_PLANS.find((p) => p.key === key);
  if (!plan) notFound();
  const checkout = await openPlanCheckout(plan);
  if (checkout.kind === "none") notFound();

  const session = await auth();
  const userId = session?.user?.id ?? null;
  // A paid pass comes back from OrangeCat for an OrangeCat account: one that is
  // not connected here would pay and get nothing.
  const linked = userId ? Boolean((await getUserById(userId))?.orangecatActorId) : false;
  const reservation = userId ? await getPlanReservation(userId).catch(() => null) : null;
  const here = planCheckoutPath(plan.key);

  return (
    <PublicPage back={<Link href="/pricing">Pricing</Link>} title={plan.name} lede={plan.tagline}>
      <div className="ui-plan" data-wide>
        <dl className="ui-plan-facts">
          {PRICING_COMPARISON.filter(saidToday).map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.values[plan.key]}</dd>
            </div>
          ))}
        </dl>
        <div className="ui-public-price-card">
          <div className="flex items-baseline gap-1.5">
            <span className="ui-public-price-amount">{`${PRICING_CURRENCY} ${plan.priceMonthly}`}</span>
            <span className="text-sm text-text-secondary">/ month</span>
          </div>
          <div className="mt-6 flex flex-col gap-3">
            {checkout.kind === "pay" && (!userId || linked) ? (
              <PayStep url={checkout.url} here={here} signedIn={Boolean(userId)} />
            ) : checkout.kind === "pay" ? (
              <ConnectToPayButton here={here} />
            ) : userId ? (
              <ReservePlanButton
                plan={plan.key}
                planName={plan.name}
                reservedPlan={reservation?.plan ?? null}
                reservedAt={reservation?.updatedAt.toISOString() ?? null}
              />
            ) : !signupsOpen() ? (
              <Link href={startAction(false).href} className="ui-public-cta w-full text-center">
                {startAction(false).label}
              </Link>
            ) : (
              <Link
                href={`${ROUTES.SIGN_UP}?callbackUrl=${encodeURIComponent(here)}`}
                className="ui-public-cta w-full text-center"
              >
                Create an account to reserve {plan.name}
              </Link>
            )}
            {checkout.kind === "reserve" && (
              <p className="text-sm text-text-secondary">
                Reserving charges nothing and commits you to nothing: your place is kept, you hear
                from us the day checkout opens for your account, and you can cancel any time.
              </p>
            )}
          </div>
          <p className="mt-6 border-t border-border-subtle pt-4 text-sm text-text-secondary">
            Want more answers today?{" "}
            <Link href={OWN_MODEL_SETTINGS_PATH} className="ui-public-link">
              Add your own model key
            </Link>
            . It works now, on every plan, and the AI company bills you directly.
          </p>
        </div>
      </div>
    </PublicPage>
  );
}

/** Signed out: an account first, so the pass has somewhere to go. */
function PayStep({ url, here, signedIn }: { url: string; here: string; signedIn: boolean }) {
  if (!signedIn)
    return (
      <Link
        href={`${ROUTES.SIGN_IN}?callbackUrl=${encodeURIComponent(here)}`}
        className="ui-public-cta w-full text-center"
      >
        Sign in to pay
      </Link>
    );
  return (
    <>
      <a href={url} className="ui-public-cta w-full text-center">
        Pay in Bitcoin
      </a>
      <p className="text-sm text-text-secondary">
        You pay on OrangeCat, with the account connected here. The plan is on for 30 days as soon as
        the payment arrives, and does not renew by itself.
      </p>
    </>
  );
}
