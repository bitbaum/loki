import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { createAgentToken, listAgentTokens, deleteAgentToken } from "@/db/queries/agent-tokens";
import { getOwnerOrgId } from "@/db/queries/orgs";
import { DEFAULT_MINT_SCOPE, MINTABLE_SCOPES } from "@/lib/agent-token-scope";
import { readJsonBody, z } from "@/lib/api/route-helpers";

const CreateBody = z.object({
  label: z.string().trim().min(1).max(80),
  // What the token is for; sets its expiry. Defaults to the runner.
  scope: z.enum(MINTABLE_SCOPES).optional(),
});

const DeleteBody = z.object({
  id: z.string().uuid(),
});

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const tokens = await listAgentTokens(userId);
  // Never expose the token (or its hash) in the list — only metadata and the
  // 8-character prefix (industry convention; GitHub PATs do the same) so the
  // user can match a row to the ck_… in their daemon.env and revoke the right one.
  const safe = tokens.map(({ token: _token, tokenHash: _hash, tokenPrefix, ...rest }) => ({
    ...rest,
    prefix: tokenPrefix ? tokenPrefix + "…" : null,
  }));
  return NextResponse.json({ tokens: safe });
}

export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const dataOrResp = await readJsonBody(req, CreateBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const { label, scope = DEFAULT_MINT_SCOPE } = dataOrResp;

  const orgId = await getOwnerOrgId(userId);
  const { token, record } = await createAgentToken(userId, label, orgId, scope);

  // Return the plaintext token exactly once — caller must store it. Also send
  // the prefix so the client can optimistically render the new row in the list
  // without a refetch.
  return NextResponse.json({
    token,
    id: record.id,
    label: record.label,
    scope: record.scope,
    expiresAt: record.expiresAt,
    createdAt: record.createdAt,
    prefix: record.tokenPrefix + "…",
  });
}

export async function DELETE(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const dataOrResp = await readJsonBody(req, DeleteBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;

  await deleteAgentToken(dataOrResp.id, userId);
  return NextResponse.json({ ok: true });
}
