import { signupsOpen } from "@/lib/auth/signup-gate";
import { landingHero, positioningLine } from "@/lib/public-story";
import { isDemoEnabled } from "@/config/demo";
import { HeroWaitlist } from "@/components/public/HeroWaitlist";
import Link from "next/link";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { getUserCount, getDefaultUser } from "@/db/queries/users";
import {
  getHeroFleetSnapshot,
  getShippedFromFeedbackSnapshot,
  type HeroFleetSnapshot,
  type ShippedFeedbackSnapshot,
} from "@/db/queries/public-fleet";
import { PublicSurface } from "@/components/public/PublicSurface";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { ProblemsSection } from "@/components/public/ProblemsSection";
import { HOME_PROBLEMS, PROBLEMS_SECTION } from "@/config/problems-we-solve";
import { HeroComposer } from "@/components/public/HeroComposer";
import { HomeDisc } from "@/components/public/HomeDisc";
import { LoopFigure, type LoopFigureKind } from "@/components/public/LoopFigure";
import { FinalCta } from "@/components/public/FinalCta";
import {
  HOME_HERO_CONSOLE,
  HOME_PRODUCT_SURFACES,
  HOME_SAFETY_NOTE,
  HOME_STEPS,
  WHERE_IT_RUNS,
} from "@/config/marketing-content";
import {
  APP_NAME,
  MARKETING_TAGLINE,
  MARKETING_HERO_PRIMARY,
  MARKETING_HERO_SECONDARY,
  MARKETING_POSITIONING,
  MARKETING_POSITIONING_SHORT,
} from "@/config/brand";
import { ROUTES } from "@/config/auth";
import { isFleetRunnerRequest } from "@/lib/fleet-runner";
import { landingRedirect } from "@/lib/landing-destination";
import { COMMISSION } from "@/config/commission";
import { BUILD_PAGE } from "@/config/build-paths";
import { BuildPaths } from "@/components/public/BuildPaths";

/** The picture for each of HOME_STEPS, in order. */
const LOOP_FIGURES: readonly LoopFigureKind[] = ["say", "build", "change"];

export default async function LandingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if ((await getUserCount()) === 0) redirect("/setup");

  // Inside the desktop app the visitor already has the runner — pitching them
  // a download is circular. Drop every "Download Loki Desktop" CTA in that case.
  const insideRunner = await isFleetRunnerRequest();
  const params = await searchParams;

  const session = await auth();
  // Onboarding is an unfinished flow — keep the redirect so the user finishes it.
  // But once onboarding is done, the homepage is just another public page they
  // are allowed to read. PublicHeaderActions surfaces an "Open Loki →"
  // entry into the app for signed-in visitors.
  let signedIn = false;
  if (session?.user) {
    const done =
      session.user.onboardingComplete === true ||
      Boolean(session.user.onboardedAt && session.user.username);
    if (!done) redirect(ROUTES.ONBOARDING);
    signedIn = true;
  }

  // Loki Desktop launches at OS startup and loads APP_URL with no path, so a
  // signed-in operator's first sight of the day was the marketing hero — a
  // pitch aimed at a stranger, which suggests nothing to do and costs a click
  // before any agent can be launched. See landingRedirect for the full rule.
  const elsewhere = landingRedirect({ insideRunner, signedIn, params });
  if (elsewhere) redirect(elsewhere);

  // Real fleet snapshot for the hero console: the SHOWCASE tier (owner
  // consented AND operator featured) plus fleet-wide totals, public-safe
  // fields only. It used to be the default user's own project list, which in a
  // multi-tenant product published one account because of who it was — see
  // db/queries/public-visibility.ts. Never fabricated; falls back to an empty
  // snapshot so the hero degrades gracefully rather than inventing numbers.
  const fleet: HeroFleetSnapshot = await getHeroFleetSnapshot().catch(() => ({
    isLive: false,
    projects: [],
    metrics: [],
  }));
  const owner = await getDefaultUser().catch(() => null);
  // "Shipped thanks to feedback" — operator-featured resolved reports only
  // (raw visitor text never auto-publishes). Renders nothing until real
  // entries exist, per the same never-fabricate doctrine as the hero.
  const emptyShipped: ShippedFeedbackSnapshot = {
    resolvedCount: 0,
    medianResolutionHours: null,
    entries: [],
  };
  const shipped: ShippedFeedbackSnapshot = owner
    ? await getShippedFromFeedbackSnapshot(owner.id).catch(() => emptyShipped)
    : emptyShipped;

  // The evidence line under the hero: counts that are not zero.
  const proof = fleet.metrics.filter((m) => String(m.value) !== "0");
  // The small line above the headline: it does not say "free" while nothing
  // can be started (lib/public-story).
  const hero = landingHero({ signedIn, signupsAreOpen: signupsOpen() });
  const positioning = positioningLine(signupsOpen(), {
    long: MARKETING_POSITIONING,
    short: MARKETING_POSITIONING_SHORT,
  });

  // One page, read top to bottom on a phone: a first screen that fills the
  // window (the promise, the one action, the evidence along its foot), then
  // chapters, each a statement over rows — no eyebrow labels, no
  // cards inside bands, and orange only on the one action
  // (docs/development/design-reset-2026-10.md). "Who it is for" was cut: its
  // three doors (start a project, change a website, already use agents)
  // repeated the problems list and the build paths word for word.
  return (
    <PublicSurface right={<PublicHeaderActions />}>
      {/* The first screen fills the window: the promise and the one action
          over the mark turning at the size of a horizon, and along its foot
          the fleet's real counts. */}
      <div className="ui-home-hero">
        <HomeDisc />
        <div className="ui-public-hero-fold ui-home-hero-fold">
          <div className="w-full max-w-5xl">
            <p className="ui-public-hero-badge">
              <span className="sm:hidden">{positioning.short}</span>
              <span className="hidden sm:inline">{positioning.long}</span>
            </p>

            <h1 className="ui-public-hero-title">
              <span className="block">{MARKETING_HERO_PRIMARY}</span>
              <span className="ui-public-hero-title-dim block">{MARKETING_HERO_SECONDARY}</span>
            </h1>

            <p className="ui-public-hero-lede">{MARKETING_TAGLINE}</p>

            {/* One primary action: say it. The other way in is a plain link
                under it — two full-width buttons read as two equal choices. */}
            {hero.action === "waitlist" ? (
              <HeroWaitlist demo={isDemoEnabled()} />
            ) : (
              <HeroComposer signedIn={signedIn} />
            )}
            <p className={hero.action === "waitlist" ? "" : "mt-4"}>
              <Link href={COMMISSION.path} className="ui-public-text-link">
                {hero.action === "waitlist"
                  ? "Change a website you have →"
                  : "Or change a website you have →"}
              </Link>
            </p>
          </div>
        </div>

        {/* The evidence: counts that are not zero, read from the fleet at
            request time. Absent when there is nothing to count, so the foot
            of the screen never holds a row of noughts. */}
        {hero.counters && proof.length > 0 && (
          <div className="ui-home-readout">
            {/* The heading sits beside the list, not in it: a definition list
                may hold only terms and their values (found by the baseline's
                accessibility scan, 10 Dec 2026). */}
            <div className="ui-home-readout-name">{HOME_HERO_CONSOLE.label}</div>
            <dl className="contents" aria-label={HOME_HERO_CONSOLE.label}>
              {proof.map((m) => (
                <div key={m.label} className="ui-home-readout-cell">
                  <dt className="ui-home-readout-label">{m.label}</dt>
                  <dd className="ui-home-readout-figure">{m.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>

      <div className="ui-home">
        {/* Showcased projects — a REAL snapshot of the FLEET, fetched
          server-side: the showcase tier (owner consented AND operator
          featured). Public-safe fields only; "Agent working" shows only when
          an agent is actually running. Absent when nothing is showcased, so
          the page never draws an empty or invented box. */}
        {fleet.projects.length > 0 && (
          <section className="ui-public-band ui-public-section" aria-labelledby="now-title">
            <div className="ui-public-container">
              <h2 id="now-title" className="ui-public-h2">
                {HOME_HERO_CONSOLE.label}
              </h2>
              <div className="ui-public-hero-console ui-home-console">
                <div className="ui-public-hero-console-bar">
                  <span className="ui-public-hero-console-label">{HOME_HERO_CONSOLE.label}</span>
                  <span
                    className={`ui-public-hero-console-live${fleet.isLive ? "" : " ui-public-hero-console-live-idle"}`}
                  >
                    {fleet.isLive ? HOME_HERO_CONSOLE.busy : HOME_HERO_CONSOLE.idle}
                  </span>
                </div>
                <div className="ui-public-hero-console-rows">
                  {fleet.projects.map((project) => (
                    <div key={project.name} className="ui-public-hero-console-row">
                      <span className="ui-public-hero-console-row-head">
                        <span
                          className={`ui-public-hero-console-dot ui-public-hero-console-dot-${project.state}`}
                        />
                        <span className="ui-public-hero-console-name">{project.name}</span>
                      </span>
                      {project.note && (
                        <span className="ui-public-hero-console-note">{project.note}</span>
                      )}
                      {/* Whose work this is. A showcased project belongs to a
                        tenant; printing it unattributed would read as "our
                        projects". Linked when they have a handle, so being
                        credited is worth something to them. */}
                      {project.by &&
                        (project.by.href ? (
                          <Link href={project.by.href} className="ui-public-hero-console-by">
                            {project.by.label}
                          </Link>
                        ) : (
                          <span className="ui-public-hero-console-by">{project.by.label}</span>
                        ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 1 — How it works, in a newcomer's words. */}
        <section className="ui-public-band ui-public-section" id="how" aria-labelledby="how-title">
          <div className="ui-public-container">
            <h2 id="how-title" className="ui-public-h2">
              From a sentence to a working site.
            </h2>
            <ol className="ui-public-section-gap ui-public-howto">
              {HOME_STEPS.map((step, i) => (
                <li key={step.number} className="ui-public-howto-step">
                  <LoopFigure kind={LOOP_FIGURES[i]} />
                  <span className="ui-public-howto-num" aria-hidden="true">
                    {step.number}
                  </span>
                  <h3 className="ui-public-howto-title">{step.title}</h3>
                  <p className="ui-public-howto-body">{step.body}</p>
                </li>
              ))}
            </ol>
            <p className="ui-public-howto-note">{HOME_SAFETY_NOTE}</p>
          </div>
        </section>

        {/* What it solves — concrete problems, a person's first, then society's.
          Right after "how it works" so the mechanism is followed by what it
          is for. Copy: config/problems-we-solve.ts. */}
        <ProblemsSection featured={HOME_PROBLEMS} />

        {/* 2 — Proof: real fixes that shipped because someone asked. */}
        {shipped.entries.length > 0 && (
          <section className="ui-public-band ui-public-section" aria-labelledby="shipped-title">
            <div className="ui-public-container">
              <h2 id="shipped-title" className="ui-public-h2">
                Notes in, fixes out.
              </h2>
              <p className="ui-public-section-lede mt-3">
                Real notes left through the Loki button on a site, fixed by an agent and put online
                {shipped.resolvedCount > 0 && ` — ${shipped.resolvedCount} so far`}.
              </p>
              <ul className="ui-public-section-gap ui-public-rows">
                {shipped.entries.map((entry) => (
                  <li
                    key={`${entry.project}-${entry.resolvedAt}`}
                    className="ui-public-surface-card"
                  >
                    <div className="ui-public-surface-card-label">
                      {/* No raw page path ("/pricing"), and the year: "fixed Jul 31"
                        read as this summer's news in November (2026-11-12). */}
                      {entry.project} · fixed{" "}
                      {new Date(entry.resolvedAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </div>
                    <p className="ui-public-surface-card-body">“{entry.excerpt}”</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {/* 3 — Three ways to get it built: yourself, with a partner, or by the
          studio. One list (config/build-paths.ts), the same rows /build shows. */}
        <section className="ui-public-band ui-public-section" aria-labelledby="paths-title">
          <div className="ui-public-container">
            <h2 id="paths-title" className="ui-public-h2">
              {BUILD_PAGE.title}
            </h2>
            <BuildPaths className="ui-public-section-gap" signedIn={signedIn} />
          </div>
        </section>

        {/* 4 — What is inside, for a visitor who wants a look first. */}
        <section className="ui-public-band ui-public-section" aria-labelledby="inside-title">
          <div className="ui-public-container">
            <h2 id="inside-title" className="ui-public-h2">
              You stay in charge.
            </h2>
            <p className="ui-public-section-lede mt-3">
              {APP_NAME} doesn&rsquo;t write code itself. It runs the AI coding agents that do — and
              shows you what they are doing, what they changed, and what went online.
            </p>
            <ul className="ui-public-section-gap ui-public-rows ui-public-rows-2">
              {HOME_PRODUCT_SURFACES.map((surface) => (
                <li key={surface.label} className="ui-public-surface-card">
                  <div className="ui-public-surface-card-label">{surface.label}</div>
                  <h3 className="ui-public-surface-card-title">{surface.title}</h3>
                  <p className="ui-public-surface-card-body">{surface.body}</p>
                </li>
              ))}
            </ul>
            <p className="mt-2">
              <Link href="/compare" className="ui-public-text-link">
                How Loki compares with Claude Code, Codex, Lovable and others →
              </Link>
            </p>
            {/* Where the work runs, honest about who can use the cloud. It was
              a section of its own (a heading, a paragraph and two cards, most
              of a phone screen) for one sentence and two links. */}
            <p className="ui-public-howto-note">{PROBLEMS_SECTION.closer.note}</p>
            <p className="mt-1 flex flex-wrap gap-x-6">
              {WHERE_IT_RUNS.options
                .filter((option) => !(insideRunner && option.cta.href === "/download"))
                .map((option) => (
                  <Link key={option.label} href={option.cta.href} className="ui-public-text-link">
                    {option.cta.label} →
                  </Link>
                ))}
            </p>
          </div>
        </section>

        {/* The shared closing block, not a hand-copied variant of it, standing
            on the studio's chevron floor. `dark` scopes the night tokens to
            this screen: the floor is bone on ink in both themes, so the room
            it lies in is night in both, and the light page ends on it. */}
        <div className="ui-home-final dark">
          <div className="ui-home-floor" aria-hidden="true" />
          <FinalCta signedIn={signedIn} />
        </div>
      </div>
    </PublicSurface>
  );
}
