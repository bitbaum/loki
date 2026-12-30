import type { ReactNode } from "react";
import Link from "next/link";
import { PublicSurface } from "@/components/public/PublicSurface";
import { HOME_STEPS, MISSION } from "@/config/marketing-content";

/**
 * Signed-out pages of the redesign: the site header, one card, a way on.
 * Phone is a full-width card under the header. A wide screen keeps that
 * card and adds what Loki is beside it, so the heading on the card is not
 * repeated and the page is not a small stack on empty black.
 */
export function AuthPage({
  children,
  showSiteNav = false,
  questionOnly = false,
}: {
  children: ReactNode;
  /** Full public places in the header. Auth forms keep the quieter logo header. */
  showSiteNav?: boolean;
  /** The add-computer question: the card alone, with no marketing beside it. */
  questionOnly?: boolean;
}) {
  return (
    <PublicSurface showNav={showSiteNav} showMenu={showSiteNav}>
      {/* Layout only: ui-auth-page is ui-auth-main without the rings. Phone
          stays a single card under the header. The feedback launcher stays. */}
      <main className="ui-auth-page">
        <div className="flex w-full max-w-5xl flex-col gap-6 lg:flex-row lg:items-start lg:justify-center lg:gap-10">
          {!questionOnly && (
            <aside className="hidden min-w-0 flex-1 lg:block lg:max-w-md lg:pt-4">
              <AuthProductAside />
            </aside>
          )}
          <div className="ui-auth-container">{children}</div>
        </div>
        <p className="ui-auth-help">
          <Link href="/support" className="ui-auth-hint-link">
            Need help? Tell us
          </Link>
        </p>
      </main>
    </PublicSurface>
  );
}

/** What Loki is, from the public copy. Shown only beside the card on a wide screen. */
export function AuthProductAside() {
  return (
    <div className="space-y-4">
      <p className="ui-kicker">Loki</p>
      <h2 className="ui-page-title">{MISSION.statement}</h2>
      <ol className="ui-auth-list">
        {HOME_STEPS.map((step) => (
          <li key={step.number}>
            {step.title}. {step.body}
          </li>
        ))}
      </ol>
    </div>
  );
}
