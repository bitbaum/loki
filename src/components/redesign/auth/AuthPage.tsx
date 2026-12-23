import type { ReactNode } from "react";
import Link from "next/link";
import { PublicSurface } from "@/components/public/PublicSurface";

/**
 * Signed-out pages of the redesign: the site header, one card, a way on.
 * Phone is a full-width card under the header. A wide screen keeps the
 * header and footer across the page and, when there is something to say
 * beside the form, a second column so the card is not a small stack in
 * empty space.
 */
export function AuthPage({
  children,
  aside,
  showSiteNav = false,
}: {
  children: ReactNode;
  /** Wide-screen column beside the card: what this page is for, and where else to go. */
  aside?: ReactNode;
  /** Full public places in the header. Auth forms keep the quieter logo header. */
  showSiteNav?: boolean;
}) {
  return (
    <PublicSurface showNav={showSiteNav} showMenu={showSiteNav}>
      <main className="ui-auth-main" data-fc-place="hidden">
        <div
          className={
            aside
              ? "flex w-full max-w-5xl flex-col gap-6 lg:flex-row lg:items-start lg:justify-center lg:gap-10"
              : "flex w-full justify-center"
          }
        >
          {aside ? (
            <aside className="hidden min-w-0 flex-1 lg:block lg:max-w-md lg:pt-4">{aside}</aside>
          ) : null}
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

export function AuthAside({
  kicker,
  title,
  body,
  points,
}: {
  kicker?: string;
  title: string;
  body: string;
  points?: readonly string[];
}) {
  return (
    <div className="space-y-4">
      {kicker ? <p className="ui-kicker">{kicker}</p> : null}
      <h2 className="ui-page-title">{title}</h2>
      <p className="ui-page-subtitle">{body}</p>
      {points && points.length > 0 ? (
        <ul className="ui-auth-list">
          {points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
