import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { createAgentToken, listAgentTokens, deleteAgentToken } from "@/db/queries/agent-tokens";
import { getOwnerOrgId } from "@/db/queries/orgs";
import { readJsonBody, z } from "@/lib/api/route-helpers";

const CreateBody = z.object({
  label: z.string().trim().min(1).max(80),
});

const DeleteBody = z.object({
  id: z.string().uuid(),
});

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const tokens = await listAgentTokens(userId);
  // Never expose the token value in list — only show metadata. Surface a short
  // prefix (industry convention; GitHub PATs do the same) so the user can match
  // a row here to the ck_… string in their daemon.env / .env.local and revoke
  // the right one without guessing.
  const safe = tokens.map(({ token, ...rest }) => ({
    ...rest,
    prefix: token.slice(0, 12) + "…",
  }));
  return NextResponse.json({ tokens: safe });
}

export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const dataOrResp = await readJsonBody(req, CreateBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const { label } = dataOrResp;

  const orgId = await getOwnerOrgId(userId);
  const { token, record } = await createAgentToken(userId, label, orgId);

  // Return the plaintext token exactly once — caller must store it. Also send
  // the prefix so the client can optimistically render the new row in the list
  // without a refetch. A machine key is not issued here: only a person saying
  // yes to a pairing code can mint one.
  return NextResponse.json({
    token,
    id: record.id,
    label: record.label,
    createdAt: record.createdAt,
    prefix: token.slice(0, 12) + "…",
  });
}

export async function DELETE(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const dataOrResp = await readJsonBody(req, DeleteBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;

  await deleteAgentToken(dataOrResp.id, userId);
  const { stopRemoteSessionsForUser } = await import("@/lib/remote-session-bus");
  stopRemoteSessionsForUser(userId);
  return NextResponse.json({ ok: true });
}
