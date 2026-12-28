import { SignInForm } from "@/components/auth/SignInForm";
import { KeepPairingCode } from "@/components/compute/machine/KeepPairingCode";
import { getEnabledAuthProviders, sharedSigninLabel } from "@/lib/auth-providers";
import { accountKitMethods } from "@/lib/auth/shared/screens";
import { redirect } from "next/navigation";
import { getSessionUserId } from "@/lib/session";
import { safeCallbackUrl } from "@/lib/auth/callback-url";
import { ROUTES } from "@/config/auth";
import { SIGNUPS_PAUSED_CODE, WAITLIST_PATH, signupsOpen } from "@/lib/auth/signup-gate";

// Server component — reads env (via the auth-providers SSOT) on the server and
// passes the result as props. This prevents the hydration mismatch that
// occurred when a "use client" component tried to read server-only process.env
// vars (always undefined on the client, causing the GitHub button to flash away
// on hydration). The enabled-provider predicates live in one place
// (src/lib/auth-providers.ts) shared with src/auth.ts, so the buttons can never
// drift from the actually-mounted providers.
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[]; callbackUrl?: string | string[] }>;
}) {
  // A sign-in link to an address with no account, refused while sign-ups are
  // closed, comes back here with ?error=SIGNUPS_PAUSED: the waitlist answers.
  const { error, callbackUrl } = await searchParams;
  if ([error].flat().includes(SIGNUPS_PAUSED_CODE)) redirect(`${WAITLIST_PATH}?from=sign-in`);
  // Someone already signed in (an old bookmark, /setup on a running install)
  // was shown an empty form as if signed out. They go where they were going.
  // The session is checked against a real account, so a stale cookie still
  // gets the form.
  if (await getSessionUserId().catch(() => null))
    redirect(safeCallbackUrl([callbackUrl].flat()[0], ROUTES.APP_HOME));
  const providers = getEnabledAuthProviders();
  return (
    <>
      <KeepPairingCode />
      <SignInForm
        githubEnabled={providers.github}
        googleEnabled={providers.google}
        twitterEnabled={providers.x}
        orangecatEnabled={providers.orangecat}
        signinLabel={sharedSigninLabel(providers)}
        passkeyEnabled={providers.passkey}
        magicLinkEnabled={providers.magicLink}
        localAuthEnabled={providers.localOwnerKeyTab}
        demoEnabled={providers.demo}
        signupsPaused={!signupsOpen()}
        accountKit={accountKitMethods()}
      />
    </>
  );
}
