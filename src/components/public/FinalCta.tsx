import { signupsOpen } from "@/lib/auth/signup-gate";
import { finalCta } from "@/lib/public-story";
import Link from "next/link";
import { ROUTES } from "@/config/auth";
import { APP_NAME } from "@/config/brand";
import { FINAL_CTA } from "@/config/marketing-content";
import { BUILD_PAGE } from "@/config/build-paths";

export function FinalCta({ signedIn = false }: { signedIn?: boolean } = {}) {
  // One story: while sign-ups are paused this block offers the waitlist, in
  // the waitlist's words (lib/public-story). Rendered on the server only.
  const cta = finalCta(signupsOpen(), FINAL_CTA);
  return (
    <div className="ui-public-container ui-public-section border-t border-border-subtle text-center">
      <h2 className="ui-public-display-lg">{signedIn ? FINAL_CTA.title : cta.title}</h2>
      <p className="ui-public-meta mx-auto mt-4 max-w-md sm:mt-6">
        {signedIn ? FINAL_CTA.note : cta.note}
      </p>
      <div className="mt-7 sm:mt-10">
        {/* Full width on a phone: this is the last thing on the page and the
            only action on it, so it should be the width of the thumb's reach,
            not a centred pill the size of its own label. */}
        {/* Sign-UP: a newcomer at the bottom of a marketing page has no
            account to sign in to. This sent them to sign-in for months. */}
        <Link
          href={signedIn ? ROUTES.APP_HOME : cta.href}
          className="ui-public-cta-lg w-full sm:w-auto"
        >
          {signedIn ? `Open ${APP_NAME}` : cta.cta}
        </Link>
        <p className="ui-public-meta mt-4">
          <Link href={BUILD_PAGE.path} className="ui-public-link-standalone">
            Or have it built — with a partner, or by the studio →
          </Link>
        </p>
      </div>
    </div>
  );
}
