"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { AuthHeading, AuthLoadingCenter, AuthShell } from "@/components/auth/AuthShell";
import { signInSucceeded } from "@/lib/auth/sign-in-result";
import { ROUTES } from "@/config/auth";

/**
 * Final hop of the OAuth 1.0a "Sign in with X" flow. The callback route set a
 * signed `x1_ticket` httpOnly cookie; here we trigger the `x-1a` Credentials
 * provider (which reads + verifies that cookie) so Auth.js mints the session
 * the normal way — CSRF and cookie handling stay in Auth.js's hands.
 *
 * Opened with no ticket, the provider refuses. That refusal stays on this
 * card, with a way back to sign-in, and never shows the raw reason.
 */
export default function XLoginComplete() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void signIn("x-1a", { callbackUrl: "/loki", redirect: false }).then((res) => {
      if (cancelled) return;
      if (signInSucceeded(res)) {
        router.push("/loki");
        return;
      }
      setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <AuthShell>
      {failed ? (
        <>
          <AuthHeading
            title="X did not finish signing you in"
            description="The sign-in from X ended before Loki had an account to open. Start again from the sign-in page."
          />
          <Link href={ROUTES.SIGN_IN} className="ui-auth-submit-btn">
            Back to sign in
          </Link>
        </>
      ) : (
        <>
          <AuthHeading title="Signing you in with X" description="One moment." />
          <AuthLoadingCenter />
        </>
      )}
    </AuthShell>
  );
}
