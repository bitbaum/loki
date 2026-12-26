import { NextResponse } from "next/server";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { jsonError, readIdParam } from "@/lib/api/route-helpers";
import { isDemoUserId } from "@/lib/demo-guard";
import { githubRepoPath } from "@/lib/register/repo-records";
import { getSessionUserId } from "@/lib/session";

/** Who may change a project's PRD: a signed-in person with more than a view of it. */
export async function prdEditor(params: Promise<{ id: string }>) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const dossier = await getProjectDossier(userId, id).catch(() => null);
  if (!dossier) return jsonError("Not found", 404, { code: "not-found" });
  if (dossier.readonly || (await isDemoUserId(userId)))
    return jsonError("You can read this PRD, not change it.", 403, { code: "readonly" });
  const gitUrl = dossier.userProject?.gitUrl ?? dossier.detail.project.gitUrl;
  const reader = { userId, projectId: id, ownerId: dossier.ownerId, gitUrl };
  // Null without a repository: only a plan kept in Loki can be changed then.
  return { ...reader, reader, repoPath: gitUrl ? githubRepoPath(gitUrl) : null };
}
