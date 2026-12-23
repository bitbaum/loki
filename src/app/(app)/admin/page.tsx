import { Suspense } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { Lock } from "lucide-react";
import { BusinessOverview } from "@/components/admin/BusinessOverview";
import { FinancialModel } from "@/components/business/FinancialModel";
import { Writeup } from "@/components/business/Writeup";
import { lokiWriteup } from "@/lib/admin/business-writeup";
import { deckFigures } from "@/lib/admin/deck-figures";
import { paymentsOpen } from "@/lib/oc-pay";
import { PRESENTATIONS } from "@/config/presentations";
import { deckLine } from "@/lib/business/deck";
import { ECOSYSTEM_LINKS } from "@/config/ecosystem";
import { loadBusinessModel } from "@/lib/admin/business-model";
import { PageLayout } from "@/components/ui/page-layout";
import { CardSkeleton } from "@/components/ui/card";
import { RevenueCard } from "@/components/system/RevenueCard";
import { PlansCard } from "@/components/system/PlansCard";
import { PrivateBuildersCard } from "@/components/system/PrivateBuildersCard";
import { GUARDED_FLAGS, flagState } from "@/config/flags";
import { getUserById, listPeopleForOperator } from "@/db/queries/users";
import { isMailConfigured } from "@bitbaum/mail-kit";
import { readiness } from "@/lib/admin/readiness";
import { ReadinessList } from "@/components/admin/ReadinessList";
import { PeopleList } from "@/components/admin/PeopleList";
import { waitlistCounts } from "@/db/queries/waitlist";
import { businessFigures, nowCards } from "@/lib/admin/overview";
import { loadAdminMetrics } from "@/lib/admin-metrics/load";
import { isOperatorUser } from "@/lib/auth/operator";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Business", robots: { index: false } };
export const dynamic = "force-dynamic";

const PARTS = [
  { label: "Now", href: "#now-title" },
  { label: "Plans and revenue", href: "#plans" },
  { label: "Business model", href: "#business-model" },
  { label: "Financial model", href: "#model" },
  { label: "Presentations", href: "#presentations" },
  { label: "Sign-ups", href: "#sign-ups" },
  { label: "People", href: "#people" },
  { label: "Ready to open", href: "#ready" },
] as const;

const DAY = 24 * 3_600_000;

/**
 * Business: the owner's one place for the business side (redesign PRD
 * section 9). Only the owner's account sees it. Anyone else, an invited or a
 * client account included, is told only the owner sees this.
 *
 * It reads, with one exception that was already on /system: granting a plan
 * by hand (PlansCard). Every figure says where it comes from, and what Loki
 * does not record says so instead of showing a zero.
 */
export default async function BusinessPage() {
  const userId = await requirePageUserId();
  const viewer = await getUserById(userId).catch(() => null);
  if (!isOperatorUser(viewer)) {
    return (
      <PageLayout title="Business">
        <EmptyState
          icon={Lock}
          title="Only the owner sees this."
          action={
            <Link href="/loki" className="ui-btn-secondary min-h-11">
              Back to Loki
            </Link>
          }
        />
      </PageLayout>
    );
  }

  const now = new Date();
  const open = signupsOpen();
  const [metrics, waitlist, people] = await Promise.all([
    loadAdminMetrics({ from: new Date(now.getTime() - 30 * DAY), to: now, now }),
    waitlistCounts().catch(() => null),
    listPeopleForOperator(200, now).catch(() => null),
  ]);
  const rails = readiness(process.env, { mailConfigured: isMailConfigured() });
  const figures = businessFigures(metrics);
  const finance = loadBusinessModel();
  const cards = nowCards({ metrics, signupsOpen: open, waitlist });

  return (
    <PageLayout
      title="Business"
      subtitle="Only you see this. Every figure says where it comes from."
    >
      <nav aria-label="On this page" className="ui-project-tabs">
        {PARTS.map((part) => (
          <a key={part.href} href={part.href} className="ui-project-tab">
            {part.label}
          </a>
        ))}
      </nav>

      <BusinessOverview cards={cards} figures={figures} />

      <section id="plans" aria-labelledby="plans-title" className="ui-biz-section scroll-mt-24">
        <h2 id="plans-title" className="ui-biz-heading">
          Plans and revenue
        </h2>
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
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

      <section
        id="business-model"
        aria-labelledby="business-model-title"
        className="ui-biz-section scroll-mt-24"
      >
        <h2 id="business-model-title" className="ui-biz-heading">
          Business model
        </h2>
        <p className="ui-biz-source">
          Nothing here is typed twice. The words are the ones Pricing shows, the plans are
          Pricing&apos;s, and the figures are read now from their sources; to change a sentence or a
          price, change it where it lives.
        </p>
        <Writeup
          sections={lokiWriteup({
            figures: deckFigures({ metrics, finance }),
            finance,
            paymentsOpen: paymentsOpen(),
          })}
        />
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

      <div className="ui-biz-pair">
        <section
          id="presentations"
          aria-labelledby="presentations-title"
          className="ui-biz-section scroll-mt-24"
        >
          <h2 id="presentations-title" className="ui-biz-heading">
            Presentations
          </h2>
          <ul className="ui-biz-decks">
            {PRESENTATIONS.map((deck) => (
              <li key={deck.slug}>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-text-primary">{deck.title}</span>
                  <span className="block text-xs text-text-tertiary">{deckLine(deck)}</span>
                </span>
                <Link
                  href={`/admin/presentations/${deck.slug}`}
                  className="ui-btn-secondary min-h-11"
                >
                  Preview
                </Link>
              </li>
            ))}
          </ul>
          <p className="text-sm text-text-secondary">
            Their words are the site&apos;s own and their numbers are read from their sources when a
            deck is opened; nothing is typed into a slide. Both are drafts for you to finish.
          </p>
          <p className="text-sm text-text-secondary">
            Sharing a deck by a personal link, seeing who opened what and turning a link off happen
            in the project&apos;s room on OrangeCat. Loki keeps no second count. A deck cannot be
            opened from such a link here yet: that needs the room to hand the link to Loki.
          </p>
          <a
            href={ECOSYSTEM_LINKS.loki}
            target="_blank"
            rel="noreferrer"
            className="ui-btn-secondary min-h-11 self-start"
          >
            Open Loki on OrangeCat
          </a>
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
            This is set on the server (LOKI_SIGNUPS_OPEN) and changed with the &ldquo;Loki
            switches&rdquo; workflow on GitHub, not from this page.
          </p>
          <p className="text-sm text-text-secondary">
            {waitlist === null
              ? "The waitlist could not be read just now."
              : waitlist.waiting === 0
                ? "Nobody is on the waitlist."
                : `${waitlist.waiting} on the waitlist: ${waitlist.confirmed} confirmed their address, ${waitlist.waiting - waitlist.confirmed} not yet, ${waitlist.invited} invited.`}
          </p>
          <Link href="/inbox/studio" className="ui-btn-secondary min-h-11 self-start">
            Studio requests
          </Link>
        </section>
      </div>

      <section id="people" aria-labelledby="people-title" className="ui-biz-section scroll-mt-24">
        <h2 id="people-title" className="ui-biz-heading">
          People
        </h2>
        {people === null ? (
          <p className="text-sm text-text-secondary">The accounts could not be read just now.</p>
        ) : (
          <>
            <p className="text-sm text-text-secondary">
              {people.length} account{people.length === 1 ? "" : "s"}, newest first.{" "}
              {people.filter((p) => p.plan !== "free").length} on a plan. AI is what each drew from
              Loki&rsquo;s own pool and plans; answers on a person&rsquo;s own key are billed by
              their AI company and are not counted here.
            </p>
            <PeopleList people={people} />
          </>
        )}
      </section>

      <div className="ui-biz-pair">
        <section id="ready" aria-labelledby="ready-title" className="ui-biz-section scroll-mt-24">
          <h2 id="ready-title" className="ui-biz-heading">
            Ready to open
          </h2>
          <p className="text-sm text-text-secondary">
            What each door needs on this server, and whether it is there. Names only: a value is
            never shown.
          </p>
          <ReadinessList rails={rails} />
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
      </div>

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
            <strong>Sharing a presentation.</strong> A personal link that opens a deck for one named
            person, with who opened what.
          </li>
        </ul>
      </section>
    </PageLayout>
  );
}
