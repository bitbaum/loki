/**
 * POST /api/invitations/rebind — the confirm step's form (app/invite/confirm-email,
 * Skif DLE-24 S3b/S7): bind the live invitation in this browser's invite cookie
 * to the provider-VERIFIED address its refused sign-in recorded on the invite
 * (lib/auth/signup-invites.ts offerInviteRebind), then back to sign-in.
 *
 * The request carries no address and none is read from it: the only address
 * that can be bound is the one recorded server-side, within 15 minutes. Once
 * per invite; the original address is kept (invited_email) and the rebind is
 * logged. The raw token in the httpOnly cookie is the proof (it came from the
 * mailed link); the cookie is SameSite=Lax, so another site cannot post this
 * form with it. Single-use and the expiry are unchanged. Rate-limited like
 * the invite page.
 */
import { NextRequest, NextResponse } from "next/server";
import { ROUTES } from "@/config/auth";
import { appUrl } from "@/lib/email";
import { logDebug } from "@/db/queries/debug-logs";
import { hitActionRateLimit } from "@/db/queries/action-rate-limits";
import { getClientIp } from "@/lib/rate-limit";
import { rateKeySecret } from "@/lib/waitlist";
import {
  INVITE_ACCEPT_LIMIT,
  INVITE_COOKIE,
  INVITE_CONFIRM_EMAIL_PATH,
  INVITE_RATE_WINDOW_MS,
  inviteRateKey,
  rebindInvite,
} from "@/lib/auth/signup-invites";

function emailDomain(email: string | null): string {
  return email ? `*@${email.split("@").pop()}` : "?";
}

export async function POST(req: NextRequest) {
  const key = inviteRateKey("accept", getClientIp(req), rateKeySecret());
  if (!(await hitActionRateLimit(key, INVITE_ACCEPT_LIMIT, INVITE_RATE_WINDOW_MS)))
    return NextResponse.json({ error: "Too many tries. Wait a little." }, { status: 429 });
  const token = req.cookies.get(INVITE_COOKIE)?.value ?? "";
  const rebound = await rebindInvite(token);
  // The audit line: which invite, and that its address changed (domains only,
  // never a full address in the log; the row keeps both).
  if (rebound)
    await logDebug({
      source: "invitations.rebind",
      level: "info",
      message: `invite rebound: ${emailDomain(rebound.from)} -> ${emailDomain(rebound.to)}`,
      meta: { inviteId: rebound.id },
    });
  const to = rebound ? `${ROUTES.SIGN_IN}?invite=ready` : INVITE_CONFIRM_EMAIL_PATH;
  return NextResponse.redirect(new URL(to, appUrl()), 303);
}
