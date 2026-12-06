/**
 * POST /api/invitations/rebind — the confirm step's form (app/invite/confirm-email,
 * Skif DLE-24 S3b): bind the live invitation in this browser's invite cookie to
 * the address the invitee's provider gave, then back to sign-in to finish.
 *
 * The raw token in the httpOnly cookie is the proof (it came from the mailed
 * link); the cookie is SameSite=Lax, so another site cannot post this form
 * with it. Single-use and the expiry are unchanged. Rate-limited like the
 * invite page.
 */
import { NextRequest, NextResponse } from "next/server";
import { ROUTES } from "@/config/auth";
import { appUrl } from "@/lib/email";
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

export async function POST(req: NextRequest) {
  const key = inviteRateKey("accept", getClientIp(req), rateKeySecret());
  if (!(await hitActionRateLimit(key, INVITE_ACCEPT_LIMIT, INVITE_RATE_WINDOW_MS)))
    return NextResponse.json({ error: "Too many tries. Wait a little." }, { status: 429 });
  const form = await req.formData().catch(() => null);
  const email = form?.get("email");
  const token = req.cookies.get(INVITE_COOKIE)?.value ?? "";
  const ok = typeof email === "string" && (await rebindInvite(token, email));
  const to = ok ? `${ROUTES.SIGN_IN}?invite=ready` : INVITE_CONFIRM_EMAIL_PATH;
  return NextResponse.redirect(new URL(to, appUrl()), 303);
}
