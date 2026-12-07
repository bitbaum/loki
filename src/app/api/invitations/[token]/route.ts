/**
 * GET /api/invitations/:token — what the invite page may know from the link:
 * whether it still works, and the one address it is for.
 *
 * A link that works also sets the httpOnly invite cookie
 * (lib/auth/signup-invites.ts INVITE_COOKIE), so the invitee may make the
 * account with a sign-in link or GitHub instead of a password: each of those
 * paths asks for the cookie's token AND the invited address. Nothing is taken
 * here; a mail scanner opening the link only leaves a cookie in its own jar.
 *
 * Rate-limited per caller in the database (the key is a keyed hash, never an
 * address).
 */
import { NextRequest, NextResponse } from "next/server";
import { lookupInvitation } from "@/db/queries/invitations";
import { hitActionRateLimit } from "@/db/queries/action-rate-limits";
import { getClientIp } from "@/lib/rate-limit";
import { rateKeySecret } from "@/lib/waitlist";
import {
  INVITE_ACCEPT_LIMIT,
  INVITE_COOKIE,
  INVITE_RATE_WINDOW_MS,
  inviteCookieOptions,
  inviteRateKey,
} from "@/lib/auth/signup-invites";

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const key = inviteRateKey("accept", getClientIp(req), rateKeySecret());
  if (!(await hitActionRateLimit(key, INVITE_ACCEPT_LIMIT, INVITE_RATE_WINDOW_MS)))
    return NextResponse.json({ error: "Too many tries. Wait a little." }, { status: 429 });
  const found = await lookupInvitation(token);
  if (found.state !== "valid" || !found.expiresAt)
    return NextResponse.json(
      { valid: false, used: found.state === "used", error: "Invalid or expired invitation." },
      { status: 404 },
    );
  const res = NextResponse.json({ valid: true, used: false, email: found.email });
  res.cookies.set(INVITE_COOKIE, token, inviteCookieOptions(found.expiresAt));
  return res;
}
