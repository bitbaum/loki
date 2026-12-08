import Link from "next/link";
import { cookies } from "next/headers";
import { ROUTES } from "@/config/auth";
import { AuthHeading, AuthIconBadge, AuthShell } from "@/components/auth/AuthShell";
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
    <AuthShell>
      <AuthHeading
        badge={<AuthIconBadge>✦</AuthIconBadge>}
        title="Open your invitation link again"
        description="Open the link in your invitation mail in this browser."
      />
      <p className="ui-auth-note">
        <Link href={ROUTES.SIGN_IN} className="ui-auth-inline-link">
          Sign in
        </Link>{" "}
        if you already have an account.
      </p>
    </AuthShell>
  );
}
