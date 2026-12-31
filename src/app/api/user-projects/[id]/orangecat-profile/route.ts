import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { PROFILE_FIELDS } from "@/lib/integrations/orangecat-profile";
import {
  checkOrangeCatProfile,
  decideOrangeCatProfileUpdate,
  linkOrangeCatProfile,
  unlinkOrangeCatProfile,
} from "@/lib/integrations/orangecat-profile-sync";

/**
 * /api/user-projects/[id]/orangecat-profile — a project's page on OrangeCat,
 * kept linked and current (src/lib/integrations/orangecat-profile-sync.ts).
 *
 *   GET     where the page stands against the project. Opening the project is
 *           the moment Loki looks, so a difference found here is put to the
 *           owner as one waiting approval. Nothing is sent.
 *   POST    { address } link a page that already exists over there.
 *   PATCH   { actionId, send } the owner's answer to a difference: send the
 *           ticked fields, keep the rest as OrangeCat has them.
 *   DELETE  forget the link. The page over there stays as it is.
 *
 * Creating a page, and taking one down, stay in ../publish-orangecat.
 */
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;

  const state = await checkOrangeCatProfile(userId, idOrResp);
  if (!state) return jsonError("Project not found.", 404);
  return jsonOk({ state });
}

const LinkBody = z.object({ address: z.string().trim().min(1).max(400) });

export async function POST(req: NextRequest, { params }: Ctx) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;
  const bodyOrResp = await readJsonBody(req, LinkBody);
  if (bodyOrResp instanceof NextResponse) return bodyOrResp;

  const result = await linkOrangeCatProfile(userId, idOrResp, bodyOrResp.address);
  if (!result.ok) return jsonError(result.error, result.status, { reason: result.reason });
  return jsonOk({ state: result.state });
}

const DecideBody = z.object({
  actionId: z.string().uuid(),
  send: z.array(z.enum(PROFILE_FIELDS)).max(PROFILE_FIELDS.length),
});

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;
  const bodyOrResp = await readJsonBody(req, DecideBody);
  if (bodyOrResp instanceof NextResponse) return bodyOrResp;

  const decided = await decideOrangeCatProfileUpdate(
    userId,
    idOrResp,
    bodyOrResp.actionId,
    bodyOrResp.send,
  );
  // Either way the page shows what is true now: what was sent is gone from the
  // list, and what failed is asked again with OrangeCat's current words.
  const state = await checkOrangeCatProfile(userId, idOrResp);
  if (!decided.ok) return jsonError(decided.error, decided.status, { state });
  return jsonOk({ sent: decided.sent, kept: decided.kept, state });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;

  const result = await unlinkOrangeCatProfile(userId, idOrResp);
  if (!result.ok) return jsonError("Project not found.", 404);
  return jsonOk({ wasLinked: result.wasLinked });
}
