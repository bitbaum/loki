import { NextRequest, NextResponse } from "next/server";
import { forgetDevice, nameDevice } from "@/db/queries/desk";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { getApiUserId } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };
const GONE = "That device is not on this account any more.";
/** An empty name goes back to what the device calls itself. */
const Name = z.object({ name: z.string().trim().max(60) });

/** PATCH /api/v1/desk/devices/<id>: name one of the person's own devices. */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(ctx.params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Name);
  if (body instanceof NextResponse) return body;
  return (await nameDevice(userId, id, body.name || null)) ? jsonOk() : jsonError(GONE, 404);
}

/** DELETE: take it off the list. It comes back when Loki is opened on it. */
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(ctx.params);
  if (id instanceof NextResponse) return id;
  return (await forgetDevice(userId, id)) ? jsonOk() : jsonError(GONE, 404);
}
