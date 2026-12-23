import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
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
import { defineBackOffice, mayOpen, screenOf } from "@bitbaum/adminkit";
import { numbersScreen, usageReport } from "@bitbaum/adminkit/numbers";
import { Numbers } from "@bitbaum/adminkit/numbers/react";
import { BackOfficeFrame } from "@bitbaum/adminkit/react";
import type { ReactNode } from "react";
import { StudioRequests } from "@/components/studio/StudioRequests";
import { listStudioRequests } from "@/db/queries/studio-requests";
import { getUserProjects } from "@/db/queries/user-projects";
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
import { loadUsageFacts } from "@/db/queries/usage-facts";
import { waitlistCounts } from "@/db/queries/waitlist";
import { businessFigures, nowCards } from "@/lib/admin/overview";
import { loadAdminMetrics } from "@/lib/admin-metrics/load";
import { isOperatorUser } from "@/lib/auth/operator";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Business", robots: { index: false } };
export const dynamic = "force-dynamic";

const DAY = 24 * 3_600_000;

/** The five screens every product has, then Loki's own (fleet AGENTS.md, "The back office"). */
const OFFICE = defineBackOffice({
  product: "Loki",
  screens: [
    numbersScreen("Loki"),
    {
      id: "presentations",
      title: "Presentations",
      lead: "Decks to show, with numbers read from their sources.",
      adminOnly: true,
    },
  ],
});

/**
 * Business: the owner's one place for the business side (redesign PRD
 * section 9), in @bitbaum/adminkit's frame. Only the owner's account sees it.
 * Anyone else, an invited or a client account included, gets the same answer
 * as an address that does not exist.
 *
 * It reads, with two exceptions: granting a plan by hand (PlansCard) and
 * answering studio requests. Every figure says where it comes from, and what
 * Loki does not record says so instead of showing a zero. A screen reads only
 * what it shows.
 */
export default async function BusinessPage({ params }: { params: Promise<{ screen?: string[] }> }) {
  const userId = await requirePageUserId();
  const viewer = await getUserById(userId).catch(() => null);
  if (!isOperatorUser(viewer)) notFound();

  const screen = screenOf((await params).screen);
  if (!screen || !mayOpen(OFFICE, screen, "admin")) notFound();
  const show = SCREENS[screen];
  if (!show) notFound();

  return (
    <div className="app-page ui-page-shell ui-page-shell-list">
      <BackOfficeFrame
        office={OFFICE}
        current={screen}
        role="admin"
        base="/admin"
        lead={LEADS[screen]}
        Link={Link}
      >
        {await show(userId)}
      </BackOfficeFrame>
    </div>
  );
}

const LEADS: Record<string, string> = {
  overview: "Only you see this. What is recorded, and where each figure comes from.",
  inbox: "Briefs and builder applications sent to the studio.",
  people: "Who can sign up, and everybody who has.",
  numbers: "Who signs up, who uses Loki and what for. Your own use is left out.",
  health: "What each door needs on this server, and whether it is there.",
};

const SCREENS: Record<string, (userId: string) => Promise<ReactNode>> = {
  overview: async () => {
    const [metrics, waitlist] = await Promise.all([
      metricsOfLastMonth(),
      waitlistCounts().catch(() => null),
    ]);
    const cards = nowCards({ metrics, signupsOpen: signupsOpen(), waitlist });
    return (
      <>
        <BusinessOverview cards={cards} figures={businessFigures(metrics)} />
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
              <strong>Sharing a presentation.</strong> A personal link that opens a deck for one
              named person, with who opened what.
            </li>
          </ul>
        </section>
      </>
    );
  },

  inbox: async (userId) => {
    const [requests, projects] = await Promise.all([
      listStudioRequests(userId),
      getUserProjects(userId),
    ]);
    return (
      <StudioRequests
        initialRequests={requests}
        projects={projects
          .filter((p) => p.entityProjectId)
          .map((p) => ({ id: p.entityProjectId!, name: p.name }))}
      />
    );
  },

  people: async () => {
    const open = signupsOpen();
    const [waitlist, people] = await Promise.all([
      waitlistCounts().catch(() => null),
      listPeopleForOperator(200, new Date()).catch(() => null),
    ]);
    return (
      <>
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
        </section>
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
                {people.filter((p) => p.plan !== "free").length} on a plan. AI is what each drew
                from Loki&rsquo;s own pool and plans; answers on a person&rsquo;s own key are billed
                by their AI company and are not counted here.
              </p>
              <PeopleList people={people} />
            </>
          )}
        </section>
      </>
    );
  },

  health: async () => {
    const rails = readiness(process.env, { mailConfigured: isMailConfigured() });
    return (
      <>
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
      </>
    );
  },

  money: async () => {
    const metrics = await metricsOfLastMonth();
    const finance = loadBusinessModel();
    return (
      <>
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
            Pricing&apos;s, and the figures are read now from their sources; to change a sentence or
            a price, change it where it lives.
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
                LOKI_BUSINESS_INPUTS_FILE. Until then no figure is shown here: the cost ledger, what
                a sale costs at most, break-even and the checks all come from that file.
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
      </>
    );
  },

  numbers: async () => {
    const facts = await loadUsageFacts().catch(() => null);
    return <Numbers report={facts && usageReport(facts, new Date())} base="/admin" Link={Link} />;
  },

  presentations: async () => (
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
            <Link href={`/admin/presentations/${deck.slug}`} className="ui-btn-secondary min-h-11">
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
        Sharing a deck by a personal link, seeing who opened what and turning a link off happen in
        the project&apos;s room on OrangeCat. Loki keeps no second count. A deck cannot be opened
        from such a link here yet: that needs the room to hand the link to Loki.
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
  ),
};

function metricsOfLastMonth() {
  const now = new Date();
  return loadAdminMetrics({ from: new Date(now.getTime() - 30 * DAY), to: now, now });
}
