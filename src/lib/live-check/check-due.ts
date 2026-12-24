/**
 * The items whose change is in production and was not looked at yet, or not
 * for a day (R49, R51, R52). Loki's browser opens what their own words name.
 */
import { getUserProjects } from "@/db/queries/user-projects";
import { listLiveChecks, plansBuiltSince } from "@/db/queries/live-checks";
import { listPrdItemRevisions } from "@/db/queries/prd-item-revisions";
import { buildReaderFor } from "@/lib/prd/build-evidence";
import { loadPrdPage } from "@/lib/prd/load";
import { githubRepoPath } from "@/lib/register/repo-records";
import { dueForCheck, liveSteps } from "./rules";
import { runLiveCheck } from "./run";

const BUILT_WITHIN_MS = 30 * 24 * 60 * 60_000;
/** Each look opens a browser on the app's own box, up to six pages. */
const LOOKS_PER_TICK = 2;

export type LiveCheckReport = { looked: number; failed: string[]; noBrowser: boolean };

export async function checkDueItems(now = Date.now()): Promise<LiveCheckReport> {
  const report: LiveCheckReport = { looked: 0, failed: [], noBrowser: false };
  for (const plan of await plansBuiltSince(new Date(now - BUILT_WITHIN_MS))) {
    const project = (await getUserProjects(plan.userId)).find(
      (p) => p.name.toLowerCase() === plan.projectKey.toLowerCase(),
    );
    const { liveUrl, gitUrl, entityProjectId: projectId } = project ?? {};
    const repoPath = gitUrl ? githubRepoPath(gitUrl) : null;
    if (!liveUrl || !projectId || !repoPath) continue;
    const { userId, slug } = plan;
    const prd = await loadPrdPage({
      gitUrl,
      viewerId: userId,
      slug,
      build: buildReaderFor(userId, gitUrl, liveUrl),
      keptFor: () => listPrdItemRevisions({ userId, repoPath, slug }),
    }).catch(() => null);
    if (prd?.state !== "ready") continue;
    const checks = await listLiveChecks(projectId, slug);
    for (const item of prd.data.phases.flatMap((p) => p.items)) {
      const steps = liveSteps(item, liveUrl);
      const commit = item.pullRequest?.mergeCommit ?? null;
      const inProduction = item.chips.some((c) => c.kind === "live" && c.met);
      const newest = checks.find((c) => c.item === item.id) ?? null;
      if (!dueForCheck({ inProduction, commit, steps }, newest, now)) continue;
      const seen = await runLiveCheck({ userId, projectId, slug, item: item.id, steps, commit });
      if (!seen) return { ...report, noBrowser: true };
      report.looked++;
      if (!seen.ok) report.failed.push(`${slug} ${item.id}`);
      if (report.looked >= LOOKS_PER_TICK) return report;
    }
  }
  return report;
}
