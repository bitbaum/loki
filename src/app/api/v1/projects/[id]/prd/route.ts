import { NextResponse } from "next/server";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { jsonError, jsonOk, readIdParam } from "@/lib/api/route-helpers";
import { latestHandover } from "@/db/queries/prd-handovers";
import { answeredSuggestions } from "@/db/queries/prd-suggestion-answers";
import { loadOpenDecisions } from "@/db/queries/prd-decisions";
import { projectStateKeys } from "@/lib/project-build-status";
import { withoutAnswered } from "@/lib/prd/suggestions";
import { listPrdItemRevisions, planPlace } from "@/db/queries/prd-item-revisions";
import { OWN_PLAN_SLUG } from "@/lib/prd/own-plan";
import { handoverOnPage } from "@/lib/prd-build/handover-step";
import { listProjectPrds, loadPrdPlans, loadPrdSections } from "@/lib/prd/load";
import { loadProjectPrd } from "@/lib/prd/project-load";
import { sectionIndex } from "@/lib/prd/sections";
import { buildReaderFor } from "@/lib/prd/build-evidence";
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
  const reader = { userId, gitUrl, projectId: idOrResp, ownerId: dossier.ownerId };
  const build = buildReaderFor(userId, gitUrl, dossier.userProject?.liveUrl);

  // `?section=<n>`: one section of the PRD as written, for "Read the full
  // PRD". The same authorization as the page: it is this project's file.
  const query = new URL(req.url).searchParams;
  const slug = query.get("slug") ?? undefined;
  if (slug !== undefined && !/^[\w.-]{1,150}$/.test(slug))
    return jsonError("Invalid plan", 400, { code: "invalid-plan" });
  // `?catalog=progress`: the same list with each plan's version and progress.
  if (query.get("catalog") === "progress")
    return jsonOk({ plans: await loadPrdPlans({ gitUrl, viewerId: userId, build }) });
  if (query.get("catalog") === "1") {
    const slugs = await listProjectPrds(gitUrl, fetch, { viewerId: userId });
    // Written down here before the project had a file: still a plan of it.
    const own = slugs.length > 0 ? planPlace(reader, OWN_PLAN_SLUG) : null;
    const more = own ? await listPrdItemRevisions(own).catch(() => []) : [];
    return jsonOk({ slugs: more.length > 0 ? [...slugs, OWN_PLAN_SLUG] : slugs });
  }
  // `&version=<file>`: the same, of an earlier version kept beside the PRD.
  const version = query.get("version") ?? undefined;
  if (version !== undefined && !/^(?:versions\/)?[\w.-]{1,150}$/.test(version))
    return jsonError("Invalid version", 400, { code: "invalid-version" });
  const wanted = query.get("section");
  if (wanted !== null) {
    const index = Number(wanted);
    if (!Number.isInteger(index) || index < 0 || index > 10_000)
      return jsonError("Invalid section", 400, { code: "invalid-section" });
    const sections = await loadPrdSections({ gitUrl, viewerId: userId, slug, version });
    const section = sections?.find((s) => s.index === index);
    if (!sections || !section) return jsonError("Not found", 404, { code: "not-found" });
    return jsonOk({
      section: { title: section.title, text: section.text },
      // An earlier version has its own sections.
      ...(version ? { sections: sectionIndex(sections) } : {}),
    });
  }
  const project = dossier.detail.project;
  const prd = await loadProjectPrd({
    viewerId: userId,
    ownerId: dossier.userProject?.userId ?? dossier.ownerId,
    project,
    userProject: dossier.userProject,
    gitUrl,
    slug,
  });
  if (prd.state === "ready") {
    const row = await latestHandover(project.id, prd.data.slug).catch(() => null);
    const repoPath = planPlace(reader, prd.data.slug)?.repoPath;
    if (repoPath)
      prd.data.statusLists = withoutAnswered(
        prd.data.statusLists,
        await answeredSuggestions({ userId, repoPath, slug: prd.data.slug }).catch(
          () => new Set<string>(),
        ),
      );
    // What was decided and no plan holds yet, for those who can put it there.
    if (!dossier.readonly)
      prd.data.decided = await loadOpenDecisions(userId, [
        ...projectStateKeys({
          name: project.name,
          userProjectName: dossier.userProject?.name,
          dirPath: dossier.userProject?.dirPath,
          gitUrl,
        }),
        prd.data.slug,
      ]).catch(() => []);
    // Handing over a whole build needs a file the sessions can read.
    if (prd.data.slug !== OWN_PLAN_SLUG)
      prd.data.handover = handoverOnPage(row, userId, dossier.ownerId === userId);
  }
  return jsonOk({ prd });
}
