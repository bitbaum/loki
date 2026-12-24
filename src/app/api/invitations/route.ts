/**
 * The operator's sign-up invitations (lib/auth/signup-invites.ts).
 *
 *   GET   — the operator's list (never a token)
 *   POST  {email}       — invite one address: the link is MAILED, never
 *                          returned, so the raw token exists only in the mail
 *   POST  {waitlist: n} — invite the n people who have waited longest;
 *                          answers with counts, never an address
 *   PATCH {id, revoke}  — withdraw an unused invitation
 *
 * Operator only (lib/auth/operator.ts), from a person's own session (a ck_
 * token or a session opened with one is refused by getSessionUserId's
 * person-only rule, lib/session.ts). Creation is rate-limited per operator in
 * the database.
 */
import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { listInvitations, revokeInvitation } from "@/db/queries/invitations";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { isOperatorId, OPERATOR_ONLY_REFUSAL } from "@/lib/auth/operator";
import { INVITE_CREATE_LIMIT } from "@/lib/auth/signup-invites";
import { inviteAddress, inviteFromWaitlist } from "@/lib/auth/invite-wave";
import { isMailConfigured } from "@bitbaum/mail-kit";

const InviteBody = z.object({
  email: z.string().trim().toLowerCase().email().optional(),
  waitlist: z.number().int().min(1).max(INVITE_CREATE_LIMIT).optional(),
});
const RevokeBody = z.object({ id: z.string().uuid(), revoke: z.literal(true) });

async function operatorOnly(): Promise<string | NextResponse> {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isOperatorId(userId))
    return NextResponse.json({ error: OPERATOR_ONLY_REFUSAL }, { status: 403 });
  return userId;
}

export async function GET() {
  const userId = await operatorOnly();
  if (userId instanceof NextResponse) return userId;
  return NextResponse.json(await listInvitations(userId));
}

export async function POST(req: NextRequest) {
  const userId = await operatorOnly();
  if (userId instanceof NextResponse) return userId;
  const body = await readJsonBody(req, InviteBody);
  if (body instanceof NextResponse) return body;
  if (!isMailConfigured())
    return NextResponse.json(
      { error: "Mail is not set up on this server, so an invitation cannot be sent." },
      { status: 503 },
    );
  if (body.waitlist !== undefined)
    return NextResponse.json(await inviteFromWaitlist(userId, body.waitlist), { status: 201 });

  if (!body.email)
    return NextResponse.json({ error: "An email address is required." }, { status: 400 });
  const made = await inviteAddress(userId, body.email);
  if (made.ok) return NextResponse.json(made.invitation, { status: 201 });
  return made.reason === "too-many"
    ? NextResponse.json(
        { error: "That's a lot of invitations in one hour. Try again a little later." },
        { status: 429 },
      )
    : NextResponse.json(
        { error: "The invitation could not be sent. Nothing was kept; try again." },
        { status: 502 },
      );
}

export async function PATCH(req: NextRequest) {
  const userId = await operatorOnly();
  if (userId instanceof NextResponse) return userId;
  const body = await readJsonBody(req, RevokeBody);
  if (body instanceof NextResponse) return body;
  const revoked = await revokeInvitation(body.id, userId);
  if (!revoked)
    return NextResponse.json(
      { error: "Nothing to withdraw: used, expired or gone." },
      { status: 409 },
    );
  return NextResponse.json({ ok: true });
}
