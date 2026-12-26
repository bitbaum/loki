/** Reads what lib/prd/progress describes, from the same loader as the PRD tab. */
import { listLiveChecks } from "@/db/queries/live-checks";
import { getProjectsLastDispatch } from "@/db/queries/projects";
import { keptChangesOf } from "@/db/queries/prd-item-revisions";
import { getUserProjects } from "@/db/queries/user-projects";
import { keepAndRefresh } from "@/lib/keep-and-refresh";
import { buildReaderFor } from "./build-evidence";
import { loadPrdPage } from "./load";
import type { ProjectProgress } from "./progress";

/** Each PRD is a read of the project's repository, so only the few in work. */
const SHOWN = 5;
/** A repository that does not answer must not hold up the start screen. */
const WAIT_MS = 8_000;

/** The start screen shows the last reading at once; a plan that could not be
 *  read this time keeps the numbers it had. */
const kept = keepAndRefresh<ProjectProgress["prd"]>({
  freshMs: 60_000,
  keepMs: 6 * 3_600_000,
  max: 500,
});

async function progressOf(
  userId: string,
  gitUrl: string | null,
  liveUrl: string | null,
  projectId: string,
): Promise<ProjectProgress["prd"] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), WAIT_MS);
  });
  const page = await Promise.race([
    loadPrdPage({
      gitUrl,
      viewerId: userId,
      keptFor: keptChangesOf({ userId, gitUrl, projectId }),
      build: buildReaderFor(userId, gitUrl, liveUrl),
      liveChecksFor: (slug) => listLiveChecks(projectId, slug),
    }).catch(() => null),
    late,
  ]);
  clearTimeout(timer);
  if (page?.state === "no-prd" || page?.state === "no-repository") return "none";
  if (page?.state !== "ready") return null;
  // Half a reading is no reading: the numbers it had stay.
  if (page.data.partial) return null;
  const { counts, nextItemId, phases } = page.data;
  const next = phases.flatMap((p) => p.items).find((i) => i.id === nextItemId);
  return {
    done: counts.built + counts.verified + counts.live,
    verified: counts.verified + counts.live,
    total: counts.total,
    next: next?.title ?? null,
  };
}

/** The project page does not wait longer than this for it. */
const NEXT_WAIT_MS = 1_500;

/**
 * What the plan says comes next. `next` null: no plan, or nothing left in it.
 * `late`: not read in time; the next visit has it, since the reading goes on.
 * The page then says so. It used to print an old line typed by hand instead.
 */
export async function planNext(
  userId: string,
  project: { gitUrl: string | null; liveUrl: string | null; entityProjectId: string },
): Promise<{ next: string | null; late: boolean }> {
  const { gitUrl, liveUrl, entityProjectId } = project;
  const read = kept(`${userId} ${entityProjectId}`, () =>
    progressOf(userId, gitUrl, liveUrl, entityProjectId),
  ).catch(() => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), NEXT_WAIT_MS);
  });
  const prd = await Promise.race([read, late]);
  clearTimeout(timer);
  return {
    next: prd && typeof prd === "object" ? prd.next : null,
    late: prd === "late",
  };
}

export async function loadProjectsProgress(
  userId: string,
): Promise<{ projects: ProjectProgress[]; total: number }> {
  const [projects, last] = await Promise.all([
    getUserProjects(userId),
    getProjectsLastDispatch(userId).catch((): Record<string, string> => ({})),
  ]);
  const open = projects.filter((p) => p.entityProjectId);
  const at = (id: string | null) => (id ? (last[id] ?? "") : "");
  const shown = [...open]
    .sort((a, b) => at(b.entityProjectId).localeCompare(at(a.entityProjectId)))
    .slice(0, SHOWN);
  return {
    projects: await Promise.all(
      shown.map(async (p) => ({
        id: p.entityProjectId!,
        name: p.name,
        prd:
          (await kept(`${userId} ${p.entityProjectId}`, () =>
            progressOf(userId, p.gitUrl, p.liveUrl, p.entityProjectId!),
          )) ?? "unread",
      })),
    ),
    total: open.length,
  };
}
