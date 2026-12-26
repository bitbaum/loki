import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BusinessOverview } from "@/components/admin/BusinessOverview";
import { OwnerChanges } from "@/components/admin/OwnerChanges";
import { PlanEditor } from "@/components/admin/PlanEditor";
import { ImproveButton } from "@/components/admin/ImproveButton";
import { MarketplaceOffice } from "@/components/admin/MarketplaceOffice";
import { latestImproveRun } from "@/db/queries/improve-runs";
import { improveOn } from "@/lib/improve/brief";
import { InviteFromWaitlist } from "@/components/admin/InviteFromWaitlist";
import { SignupsSwitch } from "@/components/admin/SignupsSwitch";
import { INVITE_CREATE_LIMIT } from "@/lib/auth/signup-invites";
import { readyToInvite } from "@/lib/waitlist-invite-words";
import { AiFleetSettings } from "@/components/settings/AiFleetSettings";
import { AiQuotaSettings } from "@/components/settings/AiQuotaSettings";
import { listOwnerChanges, readPlanChanges } from "@/db/queries/owner-settings";
import { lokiBusiness } from "@/lib/admin/adapter";
import { FinancialModel } from "@/components/business/FinancialModel";
import { Writeup } from "@/components/business/Writeup";
import { deckLine } from "@/lib/business/deck";
import { defineBackOffice, mayOpen, screenOf } from "@bitbaum/adminkit";
import { numbersScreen, usageReport } from "@bitbaum/adminkit/numbers";
import { Numbers } from "@bitbaum/adminkit/numbers/react";
import { productsScreen } from "@bitbaum/adminkit/products";
import { Products } from "@bitbaum/adminkit/products/react";
import { BackOfficeFrame } from "@bitbaum/adminkit/react";
import type { ReactNode } from "react";
import { StudioRequests } from "@/components/studio/StudioRequests";
import { listStudioRequests } from "@/db/queries/studio-requests";
import { getUserProjects } from "@/db/queries/user-projects";
import { CardSkeleton } from "@/components/ui/card";
import { RevenueCard } from "@/components/system/RevenueCard";
import { PlansCard } from "@/components/system/PlansCard";
import { PrivateBuildersCard } from "@/components/system/PrivateBuildersCard";
import { GUARDED_FLAGS, flagState, SIGNUPS_FLAG } from "@/config/flags";
import { getUserById, listPeopleForOperator } from "@/db/queries/users";
import { isMailConfigured } from "@bitbaum/mail-kit";
import { readiness } from "@/lib/admin/readiness";
import { ReadinessList } from "@/components/admin/ReadinessList";
import { PeopleList } from "@/components/admin/PeopleList";
import { loadUsageFacts } from "@/db/queries/usage-facts";
import { businessFigures, nowCards } from "@/lib/admin/overview";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Business", robots: { index: false } };
export const dynamic = "force-dynamic";

const DAY = 24 * 3_600_000;

/** The five screens every product has, then Loki's own (fleet AGENTS.md, "The back office"). */
const OFFICE = defineBackOffice({
  product: lokiBusiness.product,
  screens: [
    numbersScreen(lokiBusiness.product),
    productsScreen(),
    {
      id: "marketplace",
      title: "Marketplace",
      lead: "Requests for Loki Cloud, its prices, and what people list.",
      adminOnly: true,
    },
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
 * It reads, with these exceptions, each a deliberate press: starting the run that
 * improves the app (while its switch is on), opening or pausing
 * sign-ups, inviting from the waitlist, a plan's price and AI time, granting a plan by hand (PlansCard),
 * answering studio requests, and the marketplace: answers, prices, paused listings. Every figure says where it comes from, and what
 * Loki does not record says so instead of showing a zero. A screen reads only
 * what it shows.
 */
export default async function BusinessPage({ params }: { params: Promise<{ screen?: string[] }> }) {
  const userId = await requirePageUserId();
  const viewer = await getUserById(userId).catch(() => null);
  if (!lokiBusiness.mayOpen(viewer)) notFound();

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
  products: "How many people use each of your products, what it brings in and whether it works.",
  marketplace: "Requests for Loki Cloud, its prices, and what people list.",
  health: "What each door needs on this server, and whether it is there.",
};

const SCREENS: Record<string, (userId: string) => Promise<ReactNode>> = {
  overview: async (userId) => {
    const [metrics, waitlist, improving] = await Promise.all([
      metricsOfLastMonth(),
      lokiBusiness.waitlist().catch(() => null),
      improveOn() ? latestImproveRun(userId, lokiBusiness.improve.project).catch(() => null) : null,
    ]);
    const cards = nowCards({
      metrics,
      signupsOpen: lokiBusiness.signupsOpen(),
      waitlist,
      finance: lokiBusiness.finance(),
    });
    return (
      <>
        <BusinessOverview cards={cards} figures={businessFigures(metrics)} />
        {improveOn() && (
          <ImproveButton
            app={lokiBusiness.improve.app}
            going={improving?.open ? improving.href : null}
          />
        )}
        <section
          id="not-built"
          aria-labelledby="notbuilt-title"
          className="ui-biz-section scroll-mt-24"
        >
          <h2 id="notbuilt-title" className="ui-biz-heading">
            Not live yet
          </h2>
          <ul className="ui-biz-notbuilt">
            <li>
              <strong>What AI costs, in francs.</strong> Loki counts answers and tokens, not money,
              so cost by person, by plan and by model is not shown.
            </li>
            <li>
              <strong>Loki Cloud hours sold.</strong> Requests are answered by hand in Marketplace;
              Loki charges nothing, so nothing is counted.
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

  people: async (userId) => {
    const [waitlist, people, changes] = await Promise.all([
      lokiBusiness.waitlist().catch(() => null),
      listPeopleForOperator(200, new Date()).catch(() => null),
      listOwnerChanges(userId).catch(() => []),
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
          <SignupsSwitch />
          <OwnerChanges changes={changes.filter((c) => c.action === "signups")} />
          <p className="text-sm text-text-secondary">
            {waitlist === null
              ? "The waitlist could not be read just now."
              : waitlist.waiting === 0
                ? "Nobody is on the waitlist."
                : `${waitlist.waiting} on the waitlist: ${waitlist.confirmed} confirmed their address, ${waitlist.waiting - waitlist.confirmed} not yet, ${waitlist.invited} invited.`}
          </p>
          {waitlist !== null && waitlist.waiting > 0 && (
            <InviteFromWaitlist ready={readyToInvite(waitlist)} limit={INVITE_CREATE_LIMIT} />
          )}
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

  marketplace: async (userId) => {
    const changes = await listOwnerChanges(userId).catch(() => []);
    return (
      <>
        <MarketplaceOffice />
        <OwnerChanges
          changes={changes.filter((c) => c.action === "listing" || c.action === "cloud_price")}
        />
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
              // Sign-ups are switched in Business, so the door itself is asked.
              const on =
                flag.name === SIGNUPS_FLAG ? lokiBusiness.signupsOpen() : flagState(flag.name).on;
              return (
                <li key={flag.name}>
                  <span className="font-mono text-xs text-text-secondary">{flag.name}</span>
                  <span className={on ? "text-status-warning" : "text-text-tertiary"}>
                    {flag.plannedOnly ? "not built yet" : on ? "on" : "off"}
                  </span>
                  <span className="ui-biz-source">{flag.changes}</span>
                </li>
              );
            })}
          </ul>
        </section>
        <section aria-label="AI use on this server" className="ui-biz-section">
          <AiFleetSettings />
          <AiQuotaSettings />
        </section>
      </>
    );
  },

  money: async (userId) => {
    const [metrics, changed, changes] = await Promise.all([
      metricsOfLastMonth(),
      readPlanChanges().catch(() => ({})),
      listOwnerChanges(userId).catch(() => []),
    ]);
    const finance = lokiBusiness.finance();
    return (
      <>
        <section id="plans" aria-labelledby="plans-title" className="ui-biz-section scroll-mt-24">
          <h2 id="plans-title" className="ui-biz-heading">
            Plans and revenue
          </h2>
          <PlanEditor
            currency={lokiBusiness.currency}
            plans={lokiBusiness
              .plans()
              .flatMap((p) =>
                p.key === "personal" || p.key === "pro" || p.key === "team"
                  ? [{ ...p, key: p.key, changed: p.key in changed }]
                  : [],
              )}
          />
          <OwnerChanges changes={changes.filter((c) => c.action === "plan")} />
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
            Pricing&apos;s, and the figures are read now from their sources; to change a price, use
            the list above.
          </p>
          <Writeup sections={lokiBusiness.writeup(metrics)} />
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
                Until they are here, no cost, break-even or check is shown.{" "}
                <Link href="/admin/health#ready" className="underline">
                  See what it needs
                </Link>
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

  products: async () => <Products rows={await lokiBusiness.products()} />,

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
        {lokiBusiness.decks.map((deck) => (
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
        the project&apos;s room on OrangeCat. Loki keeps no second count. A shared link does not
        open the deck here yet.
      </p>
      <a
        href={lokiBusiness.room}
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
  return lokiBusiness.metrics({ from: new Date(now.getTime() - 30 * DAY), to: now, now });
}
