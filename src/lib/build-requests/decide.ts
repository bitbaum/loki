import {
  claimBuildRequest,
  recordBuildRequestPreview,
  reopenBuildRequest,
  settleBuildRequest,
} from "@/db/queries/build-requests";
import { getProjectPreviewCode } from "@/db/queries/preview-code";
import { upsertProjectMember } from "@/db/queries/project-access";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import type { BuildRequest } from "@/db/schema/build-requests";
import { buildFromBriefAsSite } from "@/lib/build-requests/site-path";
import { tellBuildRequest } from "@/lib/build-requests/tell";
import { newAccessCode, startWebsitePreview } from "@/lib/previews/from-website";
import { sitesBaseDomain } from "@/lib/site-cd";
import { createDataSite, dataSitesEnabled } from "@/lib/sites/data-site";
import { WebsiteBuildBody } from "@/lib/website-brief";

export type BuildDecision = { decision: "approve" } | { decision: "decline"; note: string | null };

export type DecideResult =
  { ok: true; row: BuildRequest } | { ok: false; status: number; error: string };

const PROJECT_PATH = /^\/projects\/([\da-f-]{36})\/watch$/;

/**
 * The operator's answer to a new account's build request.
 *
 * Approve builds it as the OPERATOR's client work — the cloud builder only
 * runs the operator's commands, and that is the boundary, not a formality —
 * behind a code of its own, so the visitor is never handed the code that
 * opens every other preview. If the build cannot start, the request goes back
 * to waiting with the reason, so nothing is lost and nobody is told a lie.
 *
 * With LOKI_DATA_SITES on, the request becomes a site row and version 1 from
 * its brief and is `ready` before this returns (ADR-0001; no agent). Otherwise
 * it stays `building` until its agent run ends or never starts, and
 * lib/build-requests/reconcile gives it `ready` or `failed`.
 */
export async function decideBuildRequest(
  operatorId: string,
  id: string,
  decision: BuildDecision,
): Promise<DecideResult> {
  if (decision.decision === "decline") {
    const row = await claimBuildRequest(id, "declined", decision.note?.trim() || null);
    if (!row) return { ok: false, status: 409, error: "That request was already decided." };
    void tellBuildRequest(row);
    return { ok: true, row };
  }

  const row = await claimBuildRequest(id, "building", null);
  if (!row) return { ok: false, status: 409, error: "That request was already decided." };
  // The build's own request id is this request's: the visitor's id names
  // their brief, and the operator's projects must never collide with it.
  const brief = WebsiteBuildBody.safeParse({ ...row.brief, requestId: row.id, code: undefined });
  if (!brief.success) {
    await reopenBuildRequest(id);
    return {
      ok: false,
      status: 422,
      error: "The brief in this request no longer reads; ask them to send it again.",
    };
  }
  if (dataSitesEnabled()) return decideAsSite(operatorId, row);
  const ownCode = newAccessCode();
  let started;
  try {
    started = await startWebsitePreview(operatorId, brief.data, { ownCode });
  } catch (e) {
    await reopenBuildRequest(id);
    throw e;
  }
  if (!started || !started.ok) {
    await reopenBuildRequest(id);
    return started
      ? { ok: false, status: started.status, error: started.error }
      : { ok: false, status: 503, error: "Previews are not set up on this server." };
  }
  const projectId = PROJECT_PATH.exec(started.projectPath)?.[1] ?? null;
  // A retried approval finds the preview it already made and is told nothing
  // new about it; read the address and code back from the project.
  const project = projectId ? await getUserProjectByEntityId(operatorId, projectId) : null;
  const preview = {
    projectId,
    previewUrl: started.previewUrl ?? project?.liveUrl ?? null,
    accessCode:
      started.accessCode ??
      (projectId
        ? await getProjectPreviewCode({ userId: operatorId, entityProjectId: projectId })
        : null),
  };
  await recordBuildRequestPreview(id, preview);
  // The person who asked gets a seat on the site made for them: their notes
  // are theirs, and each goes to the operator to build.
  if (projectId) await upsertProjectMember(projectId, row.userId, "client").catch(() => null);
  const done = { ...row, ...preview };
  void tellBuildRequest(done);
  return { ok: true, row: done };
}

/** The sites engine path: the row is the build, so it ends in `ready` here. */
async function decideAsSite(operatorId: string, row: BuildRequest): Promise<DecideResult> {
  let made;
  try {
    made = await buildFromBriefAsSite(operatorId, row, {
      createDataSite,
      baseDomain: sitesBaseDomain(),
    });
  } catch (e) {
    await reopenBuildRequest(row.id);
    throw e;
  }
  if (!made.ok) {
    await reopenBuildRequest(row.id);
    return { ok: false, status: made.status, error: made.error };
  }
  const preview = { projectId: made.projectId, previewUrl: made.previewUrl, accessCode: null };
  await recordBuildRequestPreview(row.id, preview);
  await upsertProjectMember(made.projectId, row.userId, "client").catch(() => null);
  const ready = await settleBuildRequest(row.id, "ready", null);
  // Not building any more (settled by someone else): report what is stored.
  const done = ready ?? { ...row, ...preview, status: "ready" as const };
  void tellBuildRequest(done);
  return { ok: true, row: done };
}
