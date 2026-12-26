/** The live picture of one account (R92), read now from its own records. */
import { listLiveChecks } from "@/db/queries/live-checks";
import { keptChangesOf } from "@/db/queries/prd-item-revisions";
import { getProjectsLastDispatch } from "@/db/queries/projects";
import { getUserProjects } from "@/db/queries/user-projects";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { fact, pictureOf, type AwarenessPicture } from "@/lib/awareness/picture";
import { readWithin } from "@/lib/awareness/read-within";
import { aiToolStatusOf } from "@/lib/status/model";
import { readStatusOnce } from "@/lib/status/read";
import { workNow } from "@/lib/status/work-now";
import { machineNameFor, machineNamesFrom } from "@/lib/machine-name";
import { buildReaderFor } from "@/lib/prd/build-evidence";
import { isOperatorId } from "@/lib/auth/operator";
import { loadPrdPage } from "@/lib/prd/load";
import { toolQuotaOf } from "@/lib/agents/tool-limits";
import { readLocalPrd } from "@/lib/prd/local-checkout";
import { githubRepoPath } from "@/lib/register/repo-records";
import { toolCapacityOf, toolStateLabel } from "@/lib/tool-state-label";

type ProjectFacts = AwarenessPicture["projects"][number];
type ProjectRow = Awaited<ReturnType<typeof getUserProjects>>[number];

const unreadPlan = (key: string, why: string, readAt: string | null): ProjectFacts => ({
  key,
  unread: why,
  done: fact<string[]>(null, "PRD page", readAt, why),
  left: fact<string[]>(null, "PRD page", readAt, why),
});

async function projectFacts(userId: string, p: ProjectRow): Promise<ProjectFacts> {
  const now = new Date().toISOString();
  const projectId = p.entityProjectId;
  const page = await loadPrdPage({
    gitUrl: p.gitUrl,
    keptFor: keptChangesOf({ userId, gitUrl: p.gitUrl, projectId }),
    build: buildReaderFor(userId, p.gitUrl, p.liveUrl),
    viewerId: userId,
    ...(projectId ? { liveChecksFor: (slug: string) => listLiveChecks(projectId, slug) } : {}),
  }).catch(() => null);
  if (page?.state === "no-prd" || page?.state === "no-repository")
    return unreadPlan(p.name, "it has no plan yet", now);
  if (page?.state !== "ready") {
    const repo = githubRepoPath(p.gitUrl)?.split("/")[1] ?? p.slug ?? p.name;
    // The checkouts on this server are the operator's: found by name alone,
    // another account's repository of the same name must not open them.
    const local = isOperatorId(userId) ? readLocalPrd(repo) : null;
    if (!local?.ok) return unreadPlan(p.name, "its PRD could not be read just now", now);
    return {
      key: p.name,
      done: fact<string[]>(
        null,
        "the project's checkout",
        now,
        "Merged work was not checked for this copy.",
      ),
      left: fact(local.left, "the project's checkout", now, ""),
    };
  }
  const items = page.data.phases.flatMap((phase) => phase.items);
  // Each item is in one of the two: built is done, though not yet proven
  // live. It used to be counted in both.
  const isDone = (status: string) =>
    status === "live" || status === "verified" || status === "built";
  const done = items.filter((item) => isDone(item.status)).map((item) => item.id);
  const left = items.filter((item) => !isDone(item.status)).map((item) => item.id);
  const next = items.find((item) => item.id === page.data.nextItemId);
  return {
    key: p.name,
    href: p.entityProjectId ? `/projects/${p.entityProjectId}#prd` : null,
    next: next ? { id: next.id, title: next.title } : null,
    done: fact(done, "merged PRs and /api/health", page.data.readAt, ""),
    left: fact(left, "PRD items not yet verified", page.data.readAt, ""),
  };
}

/**
 * How much of the plans to read. Each is a read of a repository, and an
 * account can have forty: an answer somebody waits for reads the few they work
 * on, for a short time, and says which it did not read. One that comes in
 * late is there for the next question, with the time it was read.
 */
export type PictureReach = {
  projects: number;
  waitMs: number;
  /** The project the question is about: read first, and given longer. */
  about?: string | null;
};
const ABOUT_WAIT_MS = 6_000;
const EVERYTHING: PictureReach = { projects: 100, waitMs: 20_000 };
export const FOR_AN_ANSWER: PictureReach = { projects: 6, waitMs: 1_500 };

export async function loadPicture(
  userId: string,
  reach: PictureReach = EVERYTHING,
): Promise<AwarenessPicture> {
  const now = new Date();
  const [projects, last, status, snapshots] = await Promise.all([
    getUserProjects(userId).catch(() => []),
    getProjectsLastDispatch(userId).catch((): Record<string, string> => ({})),
    readStatusOnce(userId),
    getRuntimeSnapshots(userId).catch(() => []),
  ]);
  const at = (p: ProjectRow) => (p.entityProjectId ? (last[p.entityProjectId] ?? "") : "");
  const asked = (p: ProjectRow) =>
    Boolean(reach.about) && p.name.toLowerCase() === reach.about!.toLowerCase();
  const shown = [...projects]
    .sort((a, b) => Number(asked(b)) - Number(asked(a)) || at(b).localeCompare(at(a)))
    .slice(0, reach.projects);
  const facts = await Promise.all(
    shown.map(
      async (p) =>
        (await readWithin(
          `${userId}:${p.name}`,
          asked(p) ? Math.max(reach.waitMs, ABOUT_WAIT_MS) : reach.waitMs,
          () => projectFacts(userId, p),
        )) ?? unreadPlan(p.name, "its PRD is still being read", null),
    ),
  );
  const names = status.names ?? machineNamesFrom(status.machines);
  return pictureOf({
    now,
    projects: facts,
    work: workNow(status),
    tools: snapshots.flatMap((snap) =>
      (snap.providerInventory ?? []).map((tool) => {
        const state = aiToolStatusOf({
          id: tool.id,
          label: tool.label,
          installed: tool.installed,
          auth: tool.auth,
          healthy: tool.healthy,
          disabled: tool.disabled,
          probe: tool.probe,
        }).state;
        const quota = toolQuotaOf(tool, now.getTime());
        const capacity = toolCapacityOf({ remaining: quota.remaining, out: quota.out });
        return {
          id: tool.id,
          machine: machineNameFor(names, snap.channel),
          state: toolStateLabel(capacity === "unknown" ? state : capacity),
          remaining: quota.remaining,
          resetsAt: quota.resetsAt ? new Date(quota.resetsAt).toISOString() : null,
          readAt: tool.limits?.readAt ?? tool.probe?.at ?? snap.observedAt?.toISOString?.() ?? null,
          source: quota.source,
        };
      }),
    ),
  });
}
