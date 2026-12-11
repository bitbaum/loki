import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BusinessOverview } from "@/components/admin/BusinessOverview";
import { FinancialModel } from "@/components/business/FinancialModel";
import { loadBusinessModel } from "@/lib/admin/business-model";
import { PageLayout } from "@/components/ui/page-layout";
import { CardSkeleton } from "@/components/ui/card";
import { RevenueCard } from "@/components/system/RevenueCard";
import { PlansCard } from "@/components/system/PlansCard";
import { PrivateBuildersCard } from "@/components/system/PrivateBuildersCard";
import { GUARDED_FLAGS, flagState } from "@/config/flags";
import { getUserById } from "@/db/queries/users";
import { waitlistCounts } from "@/db/queries/waitlist";
import { businessFigures, nowCards } from "@/lib/admin/overview";
import { loadAdminMetrics } from "@/lib/admin-metrics/load";
import { isOperatorUser } from "@/lib/auth/operator";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Business", robots: { index: false } };
export const dynamic = "force-dynamic";

const DAY = 24 * 3_600_000;

/**
 * Business: the owner's one place for the business side (redesign PRD
 * section 9). Only the owner's account sees it. Anyone else, an invited or a
 * client account included, gets the same answer as an address that does not
 * exist.
 *
 * It reads, with one exception that was already on /system: granting a plan
 * by hand (PlansCard). Every figure says where it comes from, and what Loki
 * does not record says so instead of showing a zero.
 */
export default async function BusinessPage() {
  const userId = await requirePageUserId();
  const viewer = await getUserById(userId).catch(() => null);
  if (!isOperatorUser(viewer)) notFound();

  const now = new Date();
  const open = signupsOpen();
  const [metrics, waitlist] = await Promise.all([
    loadAdminMetrics({ from: new Date(now.getTime() - 30 * DAY), to: now, now }),
    waitlistCounts().catch(() => null),
  ]);
  const figures = businessFigures(metrics);
  const finance = loadBusinessModel();
  const cards = nowCards({ metrics, signupsOpen: open, waitlist });

  return (
    <PageLayout title="Business" maxWidth="max-w-3xl">
      <p className="text-sm text-text-secondary">
        Only you see this. It shows what is recorded and where each figure comes from. The one thing
        that can be changed here is a plan granted by hand, under Plans and revenue.
      </p>

      <BusinessOverview cards={cards} figures={figures} />

      <section id="plans" aria-labelledby="plans-title" className="ui-biz-section scroll-mt-24">
        <h2 id="plans-title" className="ui-biz-heading">
          Plans and revenue
        </h2>
        <div className="flex flex-col gap-6">
          <Suspense fallback={<CardSkeleton />}>
            <RevenueCard />
          </Suspense>
          <Suspense fallback={<CardSkeleton />}>
            <PlansCard />
          </Suspense>
          <Suspense fallback={<CardSkeleton />}>
            <PrivateBuildersCard />
          </Suspense>
        </div>
      </section>

      <section id="model" aria-labelledby="model-title" className="ui-biz-section scroll-mt-24">
        <h2 id="model-title" className="ui-biz-heading">
          Financial model
        </h2>
        {finance.state === "ready" ? (
          <FinancialModel
            model={finance.model}
            checks={finance.checks}
            downloads={{
              ledger: "/api/admin/business-model?table=ledger",
              plans: "/api/admin/business-model?table=plans",
            }}
          />
        ) : finance.state === "not-set" ? (
          <>
            <p className="text-base text-text-primary">
              The model&apos;s inputs are not on this server.
            </p>
            <p className="text-sm text-text-secondary">
              The costs, fees and rules are the company&apos;s and are kept out of the repository.
              Put Finance&apos;s inputs on the server as JSON and name the file in
              LOKI_BUSINESS_INPUTS_FILE. Until then no figure is shown here: the cost ledger, what a
              sale costs at most, break-even and the checks all come from that file.
            </p>
          </>
        ) : (
          <>
            <p className="text-base text-text-primary">
              The model&apos;s inputs could not be used.
            </p>
            <p className="text-sm text-text-secondary">{finance.why} No figure is shown.</p>
          </>
        )}
      </section>

      <section
        id="sign-ups"
        aria-labelledby="signups-title"
        className="ui-biz-section scroll-mt-24"
      >
        <h2 id="signups-title" className="ui-biz-heading">
          Sign-ups
        </h2>
        <p className="text-base text-text-primary">
          {open ? "Sign-ups are open." : "Sign-ups are paused."}
        </p>
        <p className="text-sm text-text-secondary">
          {open
            ? "Anyone can make an account."
            : "Nobody new can make an account; a new person is offered the waitlist."}{" "}
          This is set on the server (LOKI_SIGNUPS_OPEN) and is not changed from this page.
        </p>
        <p className="text-sm text-text-secondary">
          {waitlist === null
            ? "The waitlist could not be read just now."
            : waitlist.waiting === 0
              ? "Nobody is on the waitlist."
              : `${waitlist.waiting} on the waitlist: ${waitlist.confirmed} confirmed their address, ${waitlist.waiting - waitlist.confirmed} not yet, ${waitlist.invited} invited.`}
        </p>
        <Link href="/feedback/studio" className="ui-btn-secondary min-h-11 self-start">
          Studio requests
        </Link>
      </section>

      <section aria-labelledby="switches-title" className="ui-biz-section">
        <h2 id="switches-title" className="ui-biz-heading">
          Switches only you turn on
        </h2>
        <ul className="ui-biz-switches">
          {GUARDED_FLAGS.map((flag) => {
            const state = flagState(flag.name);
            return (
              <li key={flag.name}>
                <span className="font-mono text-xs text-text-secondary">{flag.name}</span>
                <span className={state.on ? "text-status-warning" : "text-text-tertiary"}>
                  {flag.plannedOnly ? "not built yet" : state.on ? "on" : "off"}
                </span>
                <span className="ui-biz-source">{flag.changes}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section
        id="not-built"
        aria-labelledby="notbuilt-title"
        className="ui-biz-section scroll-mt-24"
      >
        <h2 id="notbuilt-title" className="ui-biz-heading">
          Not built yet
        </h2>
        <ul className="ui-biz-notbuilt">
          <li>
            <strong>Business model.</strong> The write-up with its sources, written once and quoted
            by Pricing and the presentations.
          </li>
          <li>
            <strong>Presentations.</strong> Decks shared by a personal link, with who opened what.
          </li>
        </ul>
      </section>
    </PageLayout>
  );
}
