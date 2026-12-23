import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/auth";
import { PublicPage } from "@/components/public/PublicPage";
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
    <PublicPage
      title={FUND_PAGE.title}
      lede={FUND_PAGE.lede}
      actions={
        <>
          <a href={first.href} target="_blank" rel="noopener" className="ui-public-cta">
            {first.cta} on {first.where}
          </a>
          <Link href={start.href} className="ui-public-cta-ghost">
            {startLabel}
          </Link>
        </>
      }
    >
      <ol className="ui-pp-cards" data-wide>
        {FUND_STEPS.map((step, i) => {
          const external = step.href.startsWith("http");
          return (
            <li key={step.id} className="flex">
              <Link
                href={step.href}
                className="ui-pp-card w-full"
                {...(external ? { target: "_blank", rel: "noopener" } : {})}
              >
                <span className="ui-pp-card-over">
                  {i + 1} · On {step.where}
                </span>
                <h2>{step.title}</h2>
                <p>{step.body}</p>
                <span className="ui-pp-card-link">{step.cta}</span>
              </Link>
            </li>
          );
        })}
      </ol>
      <section id="today">
        <h2>What is true today</h2>
        <ul className="ui-pp-points" data-wide>
          {FUND_FACTS.map((fact) => (
            <li key={fact.title}>
              <h3>{fact.title}</h3>
              <p>{fact.body}</p>
            </li>
          ))}
        </ul>
        <p>
          Have a budget, or want someone to build it for you?{" "}
          <Link href={BUILD_PAGE.path} className="ui-public-link">
            Three ways to build
          </Link>
        </p>
      </section>
    </PublicPage>
  );
}
