import { NextResponse, type NextRequest } from "next/server";
import { dismissAlert, getOpenAlert } from "@/db/queries/alerts";
import { jsonError, jsonOk, readIdParam } from "@/lib/api/route-helpers";
import { isDemoUserId } from "@/lib/demo-guard";
import { getApiUserId } from "@/lib/session";
import { wasteMeta } from "@/lib/waste/model";
import { endWaste } from "@/lib/waste/stop";

// POST /api/alerts/:id/stop-waste: the one press on a waste alert (PRD
// compute-continuity R951, R957). Only the account the alert was raised for, on its
// own project and with its own GitHub sign-in.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  if (await isDemoUserId(userId)) return jsonError("The demo cannot stop real work.", 403);
  const alert =
    (await getOpenAlert(userId, id, "waste_now")) ?? (await getOpenAlert(userId, id, "waste_day"));
  const waste = wasteMeta(alert?.metadata);
  if (!waste) return jsonError("This is over already.", 404);
  const ended = await endWaste(userId, waste.act);
  if (!ended.ok) return jsonError(ended.error, ended.status);
  await dismissAlert(id, userId);
  return jsonOk({ ended: true });
}
