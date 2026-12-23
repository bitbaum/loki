import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthAside, AuthPage } from "@/components/redesign/auth/AuthPage";
import { WaitlistForm } from "@/components/waitlist/WaitlistForm";
import { ROUTES } from "@/config/auth";
import { waitlistLocale } from "@/config/waitlist";
import { signupsOpen } from "@/lib/auth/signup-gate";

export const metadata: Metadata = {
  title: "Join the waitlist",
  description: "Loki isn't taking new accounts for a little while. Leave your email to be invited.",
};

/**
 * Where every way to a new account leads while sign-ups are closed
 * (lib/auth/signup-gate.ts): /sign-up, the invite pages, and a refused
 * sign-in. The moment sign-ups open, this page hands over to /sign-up.
 */
export default async function WaitlistPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  if (signupsOpen()) redirect(ROUTES.SIGN_UP);
  // "sign-in": a sign-in that found no account was sent here; the page says so.
  const from = [(await searchParams).from].flat()[0] ?? null;
  const locale = waitlistLocale((await headers()).get("accept-language"));
  return (
    <AuthPage
      aside={
        <AuthAside
          kicker="Waitlist"
          title="Sign-up is paused"
          body="Leave your email and we'll invite you as soon as sign-up reopens. Already have an account? Sign in."
        />
      }
    >
      <WaitlistForm locale={locale} from={from === "sign-in" ? from : null} />
    </AuthPage>
  );
}
