import { NextResponse } from "next/server";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { listProjectSessionStates } from "@/db/queries/project-states";
import { jsonError, jsonOk, readIdParam } from "@/lib/api/route-helpers";
import { loadPrdPage } from "@/lib/prd/load";
import { projectStateKeys } from "@/lib/project-build-status";
import { getSessionUserId } from "@/lib/session";

/**
 * GET /api/v1/projects/:id/prd — a project's PRD with each item's status
 * from evidence (redesign PRD 9A, 2.6.1).
 *
 * Auth: the browser's cookie session. Authorization is per object: the
 * dossier is read as this account, so a project the account is not on answers
 * 404, the same as one that does not exist.
 *
 * Response: `{ ok: true, prd: PrdLoadResult }` (src/lib/prd/load.ts is the
 * one definition of the shape). Read-only: nothing here writes.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;

  const dossier = await getProjectDossier(userId, idOrResp).catch(() => null);
  if (!dossier) return jsonError("Not found", 404, { code: "not-found" });

  const gitUrl = dossier.userProject?.gitUrl ?? dossier.detail.project.gitUrl;
  // The sessions' own reports, read as the project's owner files them.
  const project = dossier.detail.project;
  const sessionRows = await listProjectSessionStates(
    dossier.userProject?.userId ?? userId,
    project.id,
    projectStateKeys({
      name: project.name,
      userProjectName: dossier.userProject?.name,
      dirPath: dossier.userProject?.dirPath,
      gitUrl,
    }),
  ).catch(() => []);
  const prd = await loadPrdPage({ gitUrl, sessionRows });
  return jsonOk({ prd });
}
