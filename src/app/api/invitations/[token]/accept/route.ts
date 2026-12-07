/**
 * POST /api/invitations/:token/accept {name, password} — make the account an
 * invitation was for (lib/auth/signup-invites.ts). The address is the
 * invitation's: a request cannot choose another. Works while sign-ups are
 * closed; that is what an invitation is for. Rate-limited in the database.
 */
import { NextRequest, NextResponse } from "next/server";
import { acceptInvitation } from "@/db/queries/invitations";
import { hashPassword } from "@/lib/password";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { passwordSchema } from "@/lib/password-schema";
import { hitActionRateLimit } from "@/db/queries/action-rate-limits";
import { getClientIp } from "@/lib/rate-limit";
import { rateKeySecret } from "@/lib/waitlist";
import {
  INVITE_ACCEPT_LIMIT,
  INVITE_COOKIE,
  INVITE_RATE_WINDOW_MS,
  inviteRateKey,
  looksLikeInviteToken,
} from "@/lib/auth/signup-invites";

const AcceptBody = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters."),
  password: passwordSchema,
});

const INVALID = "This invitation is invalid or has expired.";

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!looksLikeInviteToken(token)) return NextResponse.json({ error: INVALID }, { status: 400 });
  const key = inviteRateKey("accept", getClientIp(req), rateKeySecret());
  if (!(await hitActionRateLimit(key, INVITE_ACCEPT_LIMIT, INVITE_RATE_WINDOW_MS)))
    return NextResponse.json({ error: "Too many tries. Wait a little." }, { status: 429 });

  const dataOrResp = await readJsonBody(req, AcceptBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const { name, password } = dataOrResp;

  const result = await acceptInvitation(token, name, await hashPassword(password));
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });
  const res = NextResponse.json({ ok: true, userId: result.userId });
  res.cookies.set(INVITE_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
