import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { endMachineShare, setMachineShareMode } from "@/db/queries/machine-shares";
import { SHARE_MODES } from "@/lib/machines/shares";

type Params = { params: Promise<{ id: string }> };

const Body = z.object({ mode: z.enum(SHARE_MODES) });

/** One answer for a share that is gone and one of somebody else. */
const GONE = "That is no longer shared.";

/** Change how one person may use the computer: its owner only. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  return (await setMachineShareMode(userId, id, body.mode)) ? jsonOk() : jsonError(GONE, 404);
}

/** End it at once: the owner takes it back, or the guest leaves. */
export async function DELETE(_req: NextRequest, { params }: Params) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  return (await endMachineShare(userId, id)) ? jsonOk() : jsonError(GONE, 404);
}
