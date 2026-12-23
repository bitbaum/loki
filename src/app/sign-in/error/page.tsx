import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { SignInError } from "@bitbaum/accountkit";
import { redirect } from "next/navigation";
import { ROUTES } from "@/config/auth";
import { SIGNUPS_PAUSED_CODE, WAITLIST_PATH } from "@/lib/auth/signup-gate";

export const metadata: Metadata = { title: "Sign-in did not finish", robots: { index: false } };

/**
 * Where Auth.js sends a sign-in that did not finish (pages.error). It used to
 * be Auth.js's bare "Error" page. Loki signs in several ways, so "Try again"
 * goes back to the sign-in page, which starts whichever one the person picks;
 * the provider's error code is never shown.
 */
export default async function SignInErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  // A new account refused while sign-ups are closed: the waitlist, not an error.
  if (error === SIGNUPS_PAUSED_CODE) redirect(`${WAITLIST_PATH}?from=sign-in`);
  return (
    <AuthShell>
      <SignInError
        className="ui-signin-error"
        error={error}
        retry={ROUTES.SIGN_IN}
        home="/"
        labels={{
          kicker: "Sign in to Loki",
          deniedBody: "Your sign-in went through, but Loki could not accept this account.",
          failedBody:
            "Nothing was changed. Start again — it usually works the second time. If it keeps failing, the service you signed in with may be briefly unavailable.",
        }}
      />
    </AuthShell>
  );
}
