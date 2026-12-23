import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { SignedOutCard } from "@/components/auth/SignedOutCard";
import { AuthAside, AuthPage } from "@/components/redesign/auth/AuthPage";
import { ROUTES } from "@/config/auth";

export const metadata: Metadata = {
  title: "Signed out",
  robots: { index: false },
};

/**
 * Where signing out ends (redesign PRD 6.1.1, sheets `v5-signed-out-v2-*`):
 * a resting page that says it worked, with the way back in. Signing out used
 * to end on the sign-in form, which reads as "you were refused".
 *
 * Someone who is signed in and opens this address is not told they are
 * signed out: they go to the app.
 */
export default async function SignedOutPage() {
  const session = await auth();
  if (session?.user) redirect(ROUTES.APP_HOME);
  return (
    <AuthPage
      aside={
        <AuthAside
          kicker="Signed out"
          title="See you soon"
          body="You're signed out of Loki on this device. Sign in again when you want to continue, or go back to the home page."
        />
      }
    >
      <SignedOutCard />
    </AuthPage>
  );
}
