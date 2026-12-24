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
import { listProjectPrds, loadPrdPage, loadPrdPlans, loadPrdSections } from "@/lib/prd/load";
import { sectionIndex } from "@/lib/prd/sections";
import { loadSessionIndex } from "@/lib/session-index-load";
import { keptChangesOf } from "@/db/queries/prd-item-revisions";
import { buildReaderFor } from "@/lib/prd/build-evidence";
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
  const build = buildReaderFor(userId, gitUrl, dossier.userProject?.liveUrl);

  // `?section=<n>`: one section of the PRD as written, for "Read the full
  // PRD". The same authorization as the page: it is this project's file.
  const query = new URL(req.url).searchParams;
  const slug = query.get("slug") ?? undefined;
  if (slug !== undefined && !/^[\w.-]{1,150}$/.test(slug))
    return jsonError("Invalid plan", 400, { code: "invalid-plan" });
  // `?catalog=progress`: the same list with each plan's version and progress.
  if (query.get("catalog") === "progress")
    return jsonOk({ plans: await loadPrdPlans({ gitUrl, build }) });
  if (query.get("catalog") === "1") return jsonOk({ slugs: await listProjectPrds(gitUrl) });
  // `&version=<file>`: the same, of an earlier version kept beside the PRD.
  const version = query.get("version") ?? undefined;
  if (version !== undefined && !/^(?:versions\/)?[\w.-]{1,150}$/.test(version))
    return jsonError("Invalid version", 400, { code: "invalid-version" });
  const wanted = query.get("section");
  if (wanted !== null) {
    const index = Number(wanted);
    if (!Number.isInteger(index) || index < 0 || index > 10_000)
      return jsonError("Invalid section", 400, { code: "invalid-section" });
    const sections = await loadPrdSections({ gitUrl, slug, version });
    const section = sections?.find((s) => s.index === index);
    if (!sections || !section) return jsonError("Not found", 404, { code: "not-found" });
    return jsonOk({
      section: { title: section.title, text: section.text },
      // An earlier version has its own sections.
      ...(version ? { sections: sectionIndex(sections) } : {}),
    });
  }
  // The sessions' own reports, read as the project's owner files them.
  const project = dossier.detail.project;
  const ownerId = dossier.userProject?.userId ?? userId;
  const keys = projectStateKeys({
    name: project.name,
    userProjectName: dossier.userProject?.name,
    dirPath: dossier.userProject?.dirPath,
    gitUrl,
  });
  const [sessionRows, openRuns, presence, index] = await Promise.all([
    listProjectSessionStates(ownerId, project.id, keys).catch(() => []),
    listOpenRuns(0).catch(() => []),
    getBuilderPresence(ownerId).catch(() => null),
    loadSessionIndex(ownerId).catch(() => []),
  ]);
  // Sessions started for an item from this page (R5.2): the owner's open runs
  // of THIS project that carry an item. The loader keeps those of the plan it
  // shows; another project's R1 is not this one's (R48).
  const marked = openRuns.filter(
    (run) =>
      run.userId === ownerId &&
      run.payload?.prdBuild &&
      (run.payload.projectId
        ? run.payload.projectId === project.id
        : keys.includes(run.payload.projectKey.trim().toLowerCase())),
  );
  const machineName = (channel: string) =>
    channel === "cloud" ? LOKI_CLOUD_NAME : UNNAMED_COMPUTER;
  // The newest session of a tab comes first, and is the one that counts.
  const sessionInfo = new Map(
    [...index].reverse().flatMap((row) => {
      if (!row.tab) return [];
      const channel = row.machine === "cloud" || row.machine === "local" ? row.machine : null;
      return [
        [
          row.tab.toLowerCase(),
          {
            title: row.title,
            model: row.model,
            machine: channel ? machineName(channel) : null,
            channel,
            runId: row.runId,
          },
        ] as const,
      ];
    }),
  );
  const now = Date.now();
  const sessionsFor = (slug: string) =>
    sessionsFromRuns(marked, {
      slug,
      aiToolNames: AI_TOOL_NAMES,
      machineName,
      machineOnline: presence
        ? (channel) => (channel === "cloud" ? presence.cloud : presence.local)
        : undefined,
      now,
      workingWindowMs: WORKING_WINDOW_MS,
    });
  const slugs = [...new Set(marked.map((run) => run.payload!.prdBuild!.slug))];
  // This account's own changes to the items, laid over the file's list.
  const prd = await loadPrdPage({
    gitUrl,
    slug,
    building: slugs,
    sessionInfo,
    build,
    keptFor: keptChangesOf(userId, gitUrl),
    sessionRows,
    sessions: slugs.flatMap((slug) => sessionsFor(slug)),
  });
  return jsonOk({ prd });
}
