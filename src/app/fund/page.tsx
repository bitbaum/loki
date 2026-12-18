import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/auth";
import { PublicSurface } from "@/components/public/PublicSurface";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { FUND_FACTS, FUND_PAGE, FUND_STEPS } from "@/config/fund-path";
import { BUILD_PAGE } from "@/config/build-paths";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { startAction, storyLink } from "@/lib/public-story";

export const metadata: Metadata = {
  title: "Raise it first",
  description:
    "No budget for your idea yet? Put it on OrangeCat, let people chip in, and build it with Loki when you are ready.",
};

/**
 * The road for someone with an idea and no money for it: out, funded, built.
 * The words and the three steps are `config/fund-path.ts`; this page only
 * draws them. The first step is on OrangeCat, so the page's one orange action
 * leads there; starting on Loki with money in hand is the quiet second link.
 */
export default async function FundPage() {
  const session = await auth();
  const signedIn = Boolean(session?.user);
  const signupsAreOpen = signupsOpen();
  const start = storyLink(startAction(true), { signedIn, signupsAreOpen });
  // "Have the money?" belongs only in front of starting a project: it reads
  // wrongly before "Join the waitlist" and before "Open Loki".
  const startLabel = !signedIn && signupsAreOpen ? `Have the money? ${start.label}` : start.label;
  const first = FUND_STEPS[0];
  return (
    <PublicSurface right={<PublicHeaderActions />}>
      <main className="ui-public-container py-10 sm:py-14">
        <div className="mx-auto max-w-3xl">
          <div className="text-center">
            <div className="ui-public-eyebrow">{FUND_PAGE.eyebrow}</div>
            <h1 className="ui-public-display-lg mt-3 sm:mt-4">{FUND_PAGE.title}</h1>
            <p className="ui-public-section-lede mx-auto mt-4">{FUND_PAGE.lede}</p>
            <div className="ui-fund-actions">
              <a
                href={first.href}
                target="_blank"
                rel="noopener"
                className="ui-public-cta w-full sm:w-auto"
              >
                {first.cta} on {first.where}
              </a>
              <Link href={start.href} className="ui-public-cta-ghost w-full sm:w-auto">
                {startLabel}
              </Link>
            </div>
          </div>

          <ol className="ui-fund-steps ui-public-section-gap">
            {FUND_STEPS.map((step, i) => {
              const external = step.href.startsWith("http");
              return (
                <li key={step.id} className="ui-fund-step">
                  <span className="ui-fund-step-num" aria-hidden>
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="ui-fund-step-where">On {step.where}</div>
                    <h2 className="ui-public-start-card-title mt-1">{step.title}</h2>
                    <p className="ui-public-start-card-body">{step.body}</p>
                    <Link
                      href={step.href}
                      className="ui-public-text-link mt-1"
                      {...(external ? { target: "_blank", rel: "noopener" } : {})}
                    >
                      {step.cta} →
                    </Link>
                  </div>
                </li>
              );
            })}
          </ol>

          <h2 className="ui-public-h2 ui-public-section-gap">What is true today</h2>
          <ul className="ui-public-rows ui-public-rows-2 mt-4">
            {FUND_FACTS.map((fact) => (
              <li key={fact.title} className="ui-public-start-card">
                <span className="ui-public-h3">{fact.title}</span>
                <span className="ui-public-start-card-body">{fact.body}</span>
              </li>
            ))}
          </ul>

          <p className="ui-public-meta mt-8 text-center">
            Have a budget, or want someone to build it for you?{" "}
            <Link href={BUILD_PAGE.path} className="ui-public-link-standalone">
              Three ways to build →
            </Link>
          </p>
        </div>
      </main>
    </PublicSurface>
  );
}
