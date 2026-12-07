import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { createInvitation, listInvitations } from "@/db/queries/invitations";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { checkRateLimit } from "@/lib/rate-limit";

const InviteBody = z.object({
  email: z.string().trim().email().optional().or(z.literal("")),
});

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const list = await listInvitations(userId);
  return NextResponse.json(list);
}

export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // While sign-ups are closed an addressed invitation is the way in, so how
  // many a person can make is bounded: ten a day.
  if (!checkRateLimit(`invitations:${userId}`, 10, 24 * 60 * 60_000)) {
    return NextResponse.json(
      { error: "That is ten invitations today. Make more tomorrow." },
      { status: 429 },
    );
  }

  const dataOrResp = await readJsonBody(req, InviteBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const email = dataOrResp.email || undefined;

  const invitation = await createInvitation(userId, email);
  return NextResponse.json(invitation, { status: 201 });
}
