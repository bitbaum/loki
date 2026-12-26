/**
 * A project's PRD with everything Loki knows about its build: the file and
 * the merged work (load.ts), the project's sessions, and the reader's own
 * changes. The PRD page and the hand-over read the same thing.
 */
import { listLiveChecks } from "@/db/queries/live-checks";
import { listOpenRuns } from "@/db/queries/orchestration-runs";
import { keptChangesOf } from "@/db/queries/prd-item-revisions";
import { listProjectSessionStates } from "@/db/queries/project-states";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import type { UserProject } from "@/db/schema";
import { machineNameFor } from "@/lib/machine-name";
import { loadMachineNames } from "@/lib/machine-names-load";
import { projectStateKeys } from "@/lib/project-build-status";
import { AI_TOOL_NAMES } from "@/lib/project-sessions";
import { loadSessionIndex } from "@/lib/session-index-load";
import { WORKING_WINDOW_MS } from "@/lib/status/model";
import { buildReaderFor } from "./build-evidence";
import { loadPrdPage, type PrdLoadResult } from "./load";
import { sessionsFromRuns } from "./sessions";

export async function loadProjectPrd(input: {
  /** Whose changes and GitHub sign-in are used. */
  viewerId: string;
  /** Whose sessions build it. */
  ownerId: string;
  project: { id: string; name: string };
  userProject: Pick<UserProject, "name" | "dirPath" | "liveUrl"> | null;
  gitUrl: string | null | undefined;
  slug?: string;
}): Promise<PrdLoadResult> {
  const { ownerId, project, userProject, gitUrl, slug } = input;
  // The sessions' own reports, read as the project's owner files them.
  const keys = projectStateKeys({
    name: project.name,
    userProjectName: userProject?.name,
    dirPath: userProject?.dirPath,
    gitUrl,
  });
  const [sessionRows, openRuns, presence, index, names] = await Promise.all([
    listProjectSessionStates(ownerId, project.id, keys).catch(() => []),
    listOpenRuns(0).catch(() => []),
    getBuilderPresence(ownerId).catch(() => null),
    loadSessionIndex(ownerId).catch(() => []),
    loadMachineNames(ownerId),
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
  const machineName = (channel: string) => machineNameFor(names, channel);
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
      names,
      machineOnline: presence
        ? (channel) => (channel === "cloud" ? presence.cloud : presence.local)
        : undefined,
      now,
      workingWindowMs: WORKING_WINDOW_MS,
    });
  const slugs = [...new Set(marked.map((run) => run.payload!.prdBuild!.slug))];
  // This account's own changes to the items, laid over the file's list.
  return loadPrdPage({
    gitUrl,
    viewerId: input.viewerId,
    slug,
    building: slugs,
    sessionInfo,
    build: buildReaderFor(input.viewerId, gitUrl, userProject?.liveUrl),
    keptFor: keptChangesOf({ userId: input.viewerId, gitUrl, projectId: project.id, ownerId }),
    liveChecksFor: (s) => listLiveChecks(project.id, s),
    sessionRows,
    sessions: slugs.flatMap((slug) => sessionsFor(slug)),
  });
}
