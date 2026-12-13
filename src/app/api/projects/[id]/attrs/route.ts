import { NextRequest, NextResponse } from "next/server";
import { readIdParam, readJsonBody } from "@/lib/api/route-helpers";
import {
  upsertEntityAttribute,
  deleteEntityAttribute,
  markEntityAttributeReviewed,
  SetAttrBody,
  DeleteAttrBody,
} from "@/db/queries/utils";
import { getSessionUserId } from "@/lib/session";
import { scheduleProjectProfileReindexByEntityId } from "@/lib/rag/reindex-project-profile";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;

  const dataOrResp = await readJsonBody(req, SetAttrBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;

  const ok = await upsertEntityAttribute(userId, idOrResp, dataOrResp.key, dataOrResp.value);
  if (!ok) return NextResponse.json({ error: "Not found" }, { status: 404 });
  scheduleProjectProfileReindexByEntityId(userId, idOrResp);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;

  const dataOrResp = await readJsonBody(req, DeleteAttrBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;

  await deleteEntityAttribute(userId, idOrResp, dataOrResp.key);
  scheduleProjectProfileReindexByEntityId(userId, idOrResp);
  return NextResponse.json({ ok: true });
}

/**
 * PATCH: "Still true". Marks one field as reviewed now, without changing its
 * text or the date it was changed (redesign PRD R21.1). One click on the
 * profile; the mark "may be stale" goes with it.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;

  const dataOrResp = await readJsonBody(req, DeleteAttrBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;

  const reviewedAt = await markEntityAttributeReviewed(userId, idOrResp, dataOrResp.key);
  if (!reviewedAt) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true, reviewedAt: reviewedAt.toISOString() });
}
