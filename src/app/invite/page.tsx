import { cookies } from "next/headers";
import { ROUTES } from "@/config/auth";
import { StateCard } from "@/components/auth/StateCard";
import { INVITE_COOKIE, looksLikeInviteToken } from "@/lib/auth/signup-invites";
import { InviteFlow } from "./invite-flow";

export const dynamic = "force-dynamic";

/**
 * /invite — where the address bar sits once the invite link was checked
 * (Skif DLE-24 S8): the token travels in the httpOnly invite cookie, not the
 * URL. A reload lands here and carries on from the cookie.
 */
export default async function InviteFromCookiePage() {
  const token = (await cookies()).get(INVITE_COOKIE)?.value ?? null;
  if (looksLikeInviteToken(token)) return <InviteFlow token={token.trim()} />;
  return (
    <StateCard
      title="Open your invitation link again"
      body="Loki knows your invitation by its link. Open the one in your invitation mail in this browser."
      main={{ href: ROUTES.SIGN_IN, label: "Sign in" }}
      other={{ href: "/waitlist", label: "I have no invitation" }}
    />
  );
}
