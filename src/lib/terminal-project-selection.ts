import type { TerminalContext } from "@/app/api/terminal/context/route";
import { baseProjectKey } from "@/lib/run-tab";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { earlierForProject } from "@/lib/session-list-display";

/** A missing session never grants permission to type into a different project. */
export function idleProjectFor(input: {
  requested: string | null | undefined;
  activeTab: string | null;
  loading: boolean;
  gatedMessage: string | null;
  shell: boolean;
  context: TerminalContext | null | undefined;
}) {
  if (input.activeTab || input.loading || input.gatedMessage || input.shell || !input.requested)
    return null;
  return (
    input.context?.startable?.find(
      (project) => project.name.toLowerCase() === input.requested!.toLowerCase(),
    ) ?? null
  );
}

/** Match a project to its reported session without falling through to another project. */
export function resolveProjectToTab(
  projectOrTab: string | null | undefined,
  context: TerminalContext | null | undefined,
): string | null {
  if (!projectOrTab || !context) return projectOrTab ?? null;
  const lower = projectOrTab.toLowerCase();
  const direct = context.tabs.find((tab) => tab.tab.toLowerCase() === lower);
  if (direct) return direct.tab;
  return context.tabs.find((tab) => tab.projectName?.toLowerCase() === lower)?.tab ?? projectOrTab;
}

/** The project a new task starts on: the first wanted one that can start, else the first that can. */
export function startProject<T extends { name: string }>(input: {
  startable: readonly T[];
  wanted: readonly (string | null | undefined)[];
}): T | null {
  for (const name of input.wanted) {
    const found = name && input.startable.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (found) return found;
  }
  return input.startable[0] ?? null;
}

/** The project the "nothing open" screen speaks of: picked, else named by the
 *  link, else the one worked on last. The New session dialog opens on it too. */
export function nothingOpenProject<T extends { name: string }>(input: {
  startable: readonly T[];
  sessions: readonly SessionIndexRow[];
  activeProject: string | null | undefined;
  draft: { project: string | null };
}): T | null {
  const last = earlierForProject(input.sessions, null)[0];
  return startProject({
    startable: input.startable,
    wanted: [
      input.draft.project,
      input.activeProject && baseProjectKey(input.activeProject),
      last && baseProjectKey(last.projectKey),
    ],
  });
}
