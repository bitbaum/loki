import { NextRequest, NextResponse, after } from "next/server";
import { readIdParam, readJsonBody } from "@/lib/api/route-helpers";
import {
  upsertEntityAttribute,
  deleteEntityAttribute,
  markEntityAttributeReviewed,
  SetAttrBody,
  DeleteAttrBody,
} from "@/db/queries/utils";
import { getProjectAccess } from "@/db/queries/project-access";
import { getUserById } from "@/db/queries/users";
import { isProposalKey, memberSource, PROPOSABLE_KEYS, proposalKey } from "@/lib/project-proposals";
import { getSessionUserId } from "@/lib/session";
import { scheduleProjectProfileReindexByEntityId } from "@/lib/rag/reindex-project-profile";
import { attrTouchesOrangeCatPage } from "@/lib/integrations/orangecat-profile";
import { lookAfterSave } from "@/lib/integrations/orangecat-profile-sync";

/**
 * The Story is what the project's OrangeCat page is written from. When one of
 * its public fields is saved, Loki looks at that page once the answer is out,
 * and a difference waits for the owner's yes (orangecat-profile-sync.ts).
 */
function lookAtOrangeCatPage(userId: string, projectId: string, key: string) {
  if (attrTouchesOrangeCatPage(key)) after(() => lookAfterSave(userId, projectId));
}

/** An editor's mission or vision waits beside the owner's until they confirm it. */
async function proposeAsMember(
  userId: string,
  projectId: string,
  field: { key: string; value: string },
): Promise<boolean> {
  if (!PROPOSABLE_KEYS.includes(field.key)) return false;
  const access = await getProjectAccess(userId, projectId);
  if (access?.role !== "editor") return false;
  const member = await getUserById(userId);
  return upsertEntityAttribute(
    access.ownerUserId,
    projectId,
    proposalKey(field.key),
    field.value.slice(0, 2000),
    memberSource(member?.name ?? member?.email),
  );
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;

  const dataOrResp = await readJsonBody(req, SetAttrBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;

  // A member's wording is a proposal, stored only through the branch below.
  if (isProposalKey(dataOrResp.key))
    return NextResponse.json({ error: "Change the field itself." }, { status: 400 });
  const ok = await upsertEntityAttribute(userId, idOrResp, dataOrResp.key, dataOrResp.value);
  if (!ok && (await proposeAsMember(userId, idOrResp, dataOrResp)))
    return NextResponse.json({ ok: true, proposed: true });
  if (!ok) return NextResponse.json({ error: "Not found" }, { status: 404 });
  scheduleProjectProfileReindexByEntityId(userId, idOrResp);
  lookAtOrangeCatPage(userId, idOrResp, dataOrResp.key);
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
  lookAtOrangeCatPage(userId, idOrResp, dataOrResp.key);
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
