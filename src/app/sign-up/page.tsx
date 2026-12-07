import { SignUpForm } from "@/components/auth/SignUpForm";
import { getEnabledAuthProviders, sharedSigninLabel } from "@/lib/auth-providers";
import { accountKitMethods } from "@/lib/auth/shared/screens";
import { redirect } from "next/navigation";
import { WAITLIST_PATH, signupsOpen } from "@/lib/auth/signup-gate";

// Server component — same pattern (and same reason) as sign-in/page.tsx:
// provider flags come from server env via the auth-providers SSOT, so the
// buttons can never drift from the actually-mounted providers.
export default function SignUpPage() {
  // Closed sign-ups (lib/auth/signup-gate.ts): every "create an account"
  // button on the site lands here, and from here on the waitlist.
  if (!signupsOpen()) redirect(`${WAITLIST_PATH}?from=sign-up`);
  const providers = getEnabledAuthProviders();
  return (
    <SignUpForm
      oauthFlags={{
        orangecatEnabled: providers.orangecat,
        signinLabel: sharedSigninLabel(providers),
        githubEnabled: providers.github,
        googleEnabled: providers.google,
        twitterEnabled: providers.x,
      }}
      magicLinkEnabled={providers.magicLink}
      accountKit={accountKitMethods()}
    />
  );
}
