import { listOpenRuns } from "@/db/queries/orchestration-runs";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import { LOKI_CLOUD_NAME, UNNAMED_COMPUTER } from "@/lib/machine-name";
import { sessionsFromRuns } from "@/lib/prd/sessions";
import { AI_TOOL_NAMES } from "@/lib/project-sessions";
import { WORKING_WINDOW_MS } from "@/lib/status/model";
import { NextResponse } from "next/server";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { listProjectSessionStates } from "@/db/queries/project-states";
import { jsonError, jsonOk, readIdParam } from "@/lib/api/route-helpers";
import { listProjectPrds, loadPrdPage, loadPrdPlans, loadPrdSection } from "@/lib/prd/load";
import { withItemChanges } from "@/lib/prd/revise-item";
import { githubRepoPath } from "@/lib/register/repo-records";
import { listPrdItemRevisions } from "@/db/queries/prd-item-revisions";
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
 * With `?section=<n>` it answers one section of the PRD as written:
 * `{ ok: true, section: { title, text } }`.
 *
 * Response: `{ ok: true, prd: PrdLoadResult }` (src/lib/prd/load.ts is the
 * one definition of the shape). Read-only: nothing here writes.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;

  const dossier = await getProjectDossier(userId, idOrResp).catch(() => null);
  if (!dossier) return jsonError("Not found", 404, { code: "not-found" });

  const gitUrl = dossier.userProject?.gitUrl ?? dossier.detail.project.gitUrl;

  // `?section=<n>`: one section of the PRD as written, for "Read the full
  // PRD". The same authorization as the page: it is this project's file.
  const query = new URL(req.url).searchParams;
  const slug = query.get("slug") ?? undefined;
  if (slug !== undefined && !/^[\w.-]{1,150}$/.test(slug))
    return jsonError("Invalid plan", 400, { code: "invalid-plan" });
  // `?catalog=progress`: the same list with each plan's version and progress.
  if (query.get("catalog") === "progress") return jsonOk({ plans: await loadPrdPlans({ gitUrl }) });
  if (query.get("catalog") === "1") return jsonOk({ slugs: await listProjectPrds(gitUrl) });
  const wanted = query.get("section");
  if (wanted !== null) {
    const index = Number(wanted);
    if (!Number.isInteger(index) || index < 0 || index > 10_000)
      return jsonError("Invalid section", 400, { code: "invalid-section" });
    const section = await loadPrdSection({ gitUrl, slug, index });
    if (!section) return jsonError("Not found", 404, { code: "not-found" });
    return jsonOk({ section: { title: section.title, text: section.text } });
  }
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
  // Sessions started for an item from this page: the owner's open runs that
  // carry the item (R5.2). Their slug is matched once the PRD is known, so
  // every marked run is passed and the loader keeps the ones for this PRD.
  const ownerId = dossier.userProject?.userId ?? userId;
  const marked = (await listOpenRuns(0).catch(() => [])).filter(
    (run) => run.userId === ownerId && run.payload?.prdBuild,
  );
  const presence = await getBuilderPresence(ownerId).catch(() => null);
  const now = Date.now();
  const sessionsFor = (slug: string) =>
    sessionsFromRuns(marked, {
      slug,
      aiToolNames: AI_TOOL_NAMES,
      machineName: (channel) => (channel === "cloud" ? LOKI_CLOUD_NAME : UNNAMED_COMPUTER),
      machineOnline: presence
        ? (channel) => (channel === "cloud" ? presence.cloud : presence.local)
        : undefined,
      now,
      workingWindowMs: WORKING_WINDOW_MS,
    });
  const slugs = [...new Set(marked.map((run) => run.payload!.prdBuild!.slug))];
  const prd = await loadPrdPage({
    gitUrl,
    slug,
    sessionRows,
    sessions: slugs.flatMap((slug) => sessionsFor(slug)),
  });
  // This account's kept changes to items, laid over the file's wording
  // (src/lib/prd/revise-item.ts). A failed read shows the file as it is.
  if (prd.state === "ready") {
    const repoPath = gitUrl ? githubRepoPath(gitUrl) : null;
    const kept = repoPath
      ? await listPrdItemRevisions({ userId, repoPath, slug: prd.data.slug }).catch(() => [])
      : [];
    if (kept.length > 0)
      for (const phase of prd.data.phases) phase.items = withItemChanges(phase.items, kept);
  }
  return jsonOk({ prd });
}
