import { NextResponse, type NextRequest } from "next/server";
import { openHandover, withdrawHandover } from "@/db/queries/prd-handovers";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { recordControlAuditEvent } from "@/db/queries/control-audit-events";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { isDemoUserId } from "@/lib/demo-guard";
import { ORCHESTRATION_ADAPTER_IDS } from "@/lib/orchestration/contract";
import { lookAtHandover } from "@/lib/prd-build/handover-run";
import { phasesBuilt } from "@/lib/prd-build/handover-step";
import { loadProjectPrd } from "@/lib/prd/project-load";
import { getSessionUserId } from "@/lib/session";

const SLUG = z.string().regex(/^[\w.-]{1,150}$/);
const GiveBody = z.object({
  slug: SLUG,
  /** The version the person saw when they said yes. */
  version: z.string().trim().max(20).nullable(),
  tool: z
    .object({
      agent: z.enum(ORCHESTRATION_ADAPTER_IDS),
      channel: z.enum(["cloud", "local"]),
      model: z
        .string()
        .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,99}$/)
        .nullable(),
    })
    .nullable()
    .default(null),
});
const TakeBackBody = z.object({ slug: SLUG });

/**
 * /api/v1/projects/:id/prd/handover: the one yes to build a whole PRD (R5.2).
 *
 * POST   {slug,version,tool}  hand it over; the first item is started at once.
 * DELETE {slug}               take it back; what runs finishes, nothing new starts.
 *
 * Auth: the browser's cookie session, and only the project's owner: the
 * sessions run on their machines and AI accounts.
 */
async function owner(params: Promise<{ id: string }>) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const dossier = await getProjectDossier(userId, id).catch(() => null);
  if (!dossier) return jsonError("Not found", 404, { code: "not-found" });
  if (dossier.ownerId !== userId || dossier.readonly || (await isDemoUserId(userId)))
    return jsonError("Only the project's owner can hand over its PRD.", 403, { code: "readonly" });
  return { userId, projectId: id, dossier };
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await readJsonBody(req, GiveBody);
  if (body instanceof NextResponse) return body;
  const ctx = await owner(params);
  if (ctx instanceof NextResponse) return ctx;
  const { userId, projectId, dossier } = ctx;
  if (!dossier.userProject)
    return jsonError("This project has no folder or repository a session could work in.", 409, {
      code: "no-workspace",
    });

  const prd = await loadProjectPrd({
    viewerId: userId,
    ownerId: userId,
    project: dossier.detail.project,
    userProject: dossier.userProject,
    gitUrl: dossier.userProject.gitUrl ?? dossier.detail.project.gitUrl,
    slug: body.slug,
  });
  if (prd.state !== "ready")
    return jsonError("The PRD could not be read just now. Nothing was handed over.", 409, {
      code: "unreadable",
    });
  // The yes is to the text the person read.
  if (prd.data.version !== body.version)
    return jsonError("The PRD has a new version. Look at it, then hand it over.", 409, {
      code: "new-version",
    });
  const row = await openHandover({
    userId,
    projectId,
    slug: prd.data.slug,
    version: prd.data.version,
    versionWhen: prd.data.versionWhen,
    tool: body.tool,
    // What was built before the yes is not news.
    told: phasesBuilt(prd.data).map((n) => n.key),
  });
  if (!row) return jsonError("This PRD is handed over already.", 409, { code: "already" });
  void recordControlAuditEvent({
    userId,
    event: "prd_build",
    source: "api/v1/projects/prd/handover",
    action: "handed-over",
    reason: `Handed over ${prd.data.slug}${prd.data.version ? ` ${prd.data.version}` : ""}`,
    meta: { projectId, handoverId: row.id },
  });
  // The yes stands whatever this first look finds: the watchdog looks again.
  const look = await lookAtHandover(row.id).catch((e) => {
    console.error("[prd-handover] first look:", e);
    return null;
  });
  return jsonOk({ started: look?.started ?? null, text: look?.text ?? null });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await readJsonBody(req, TakeBackBody);
  if (body instanceof NextResponse) return body;
  const ctx = await owner(params);
  if (ctx instanceof NextResponse) return ctx;
  const taken = await withdrawHandover({
    userId: ctx.userId,
    projectId: ctx.projectId,
    slug: body.slug,
  });
  if (taken)
    void recordControlAuditEvent({
      userId: ctx.userId,
      event: "prd_build",
      source: "api/v1/projects/prd/handover",
      action: "taken-back",
      reason: `Took back the hand-over of ${body.slug}`,
      meta: { projectId: ctx.projectId },
    });
  return jsonOk({ taken });
}
