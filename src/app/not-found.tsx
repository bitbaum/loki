import Link from "next/link";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { PublicSurface } from "@/components/public/PublicSurface";

export const metadata = { title: "Page not found" };

/**
 * Any address nothing answers, outside the signed-in shell (a mistyped public
 * link, a deleted article, an old bookmark). Without this file the framework
 * drew its own bare "404 | This page could not be found." on a black screen:
 * no brand, no menu and no way back, so the only move left was the browser's
 * Back button. That is a dead end (fleet AGENTS.md, "No dead ends").
 *
 * The public header gives the way to everything public; the filled button goes
 * to the start, which is the app for someone signed in and the homepage for
 * everyone else (`/` decides). Pages inside the app have their own, in
 * (app)/not-found.tsx, which keeps the sidebar and the bottom bar.
 *
 * Unknown addresses used to send a signed-out visitor to the sign-in form,
 * which reads as "you were refused" (redesign PRD R134-13.11).
 */
export default function NotFound() {
  return (
    <PublicSurface right={<PublicHeaderActions />}>
      <main className="ui-notfound">
        <p className="ui-notfound-code" aria-hidden="true">
          404
        </p>
        <h1 className="ui-notfound-title">Page not found</h1>
        <p className="ui-notfound-text">
          This page doesn’t exist. It may have moved, or the address has a typo.
        </p>
        <div className="ui-notfound-ways">
          <Link href="/" className="ui-public-cta">
            Go home
          </Link>
          <Link href="/docs" className="ui-public-cta-ghost">
            Search the docs
          </Link>
        </div>
        <p className="ui-notfound-tell">
          Followed a link here?{" "}
          <Link href="/support" className="ui-auth-hint-link">
            Tell us where it was
          </Link>
        </p>
      </main>
    </PublicSurface>
  );
}
