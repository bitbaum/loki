import Link from "next/link";
import { cookies } from "next/headers";
import { ROUTES } from "@/config/auth";
import {
  AuthCard,
  AuthHeading,
  AuthIconBadge,
  AuthShell,
  AuthSubmitButton,
} from "@/components/auth/AuthShell";
import {
  findInviteByToken,
  INVITE_COOKIE,
  inviteState,
  normalizeInviteEmail,
} from "@/lib/auth/signup-invites";

export const dynamic = "force-dynamic";

/**
 * The invitee signed in with GitHub (or another provider) whose address is not
 * the one the invitation was sent to (Skif DLE-24 S3b). Not a refusal: one
 * confirm binds the invitation to this account's address, then they sign in
 * again the same way. Only the holder of the invite (its httpOnly cookie, set
 * by the mailed link) sees the form; the invitation stays single-use and keeps
 * its expiry.
 */
export default async function ConfirmInviteEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email: raw } = await searchParams;
  const email = normalizeInviteEmail(raw);
  const token = (await cookies()).get(INVITE_COOKIE)?.value ?? null;
  const invite = token ? await findInviteByToken(token) : null;
  const live = inviteState(invite) === "valid";

  if (!email || !live) {
    return (
      <AuthShell>
        <AuthHeading
          badge={<AuthIconBadge>✦</AuthIconBadge>}
          title="Open your invitation link again"
          description="Open the link in your invitation mail in this browser, then sign in."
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

  return (
    <AuthShell>
      <AuthHeading
        badge={<AuthIconBadge>✦</AuthIconBadge>}
        title="Use your invitation for this account?"
        description={`Your invitation was sent to ${invite!.email}. The account you signed in with uses ${email}.`}
      />
      <AuthCard>
        <form method="post" action="/api/invitations/rebind" className="space-y-4">
          <input type="hidden" name="email" value={email} />
          <AuthSubmitButton label={`Use it for ${email} →`} loadingLabel="Saving…" />
        </form>
      </AuthCard>
      <p className="ui-auth-note">
        Or{" "}
        <Link href={ROUTES.SIGN_IN} className="ui-auth-inline-link">
          sign in with {invite!.email}
        </Link>{" "}
        instead.
      </p>
    </AuthShell>
  );
}
