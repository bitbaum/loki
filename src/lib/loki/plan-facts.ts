/** A project's plan as facts for one of Loki's own answers, and which project is meant. Pure. */
import { describePlan } from "@/lib/mcp/describe-plan";
import type { PlanRead } from "@/lib/mcp/types";
import { resolveProjectFromContext } from "@/lib/project-mention";
import { githubRepoPath } from "@/lib/register/repo-records";

/** A plan that did not come in time is said to be late, never guessed at. */
export function planFacts(projectKey: string, plan: PlanRead | null): string {
  return plan
    ? `The plan of ${projectKey}. It is the answer to what is built, what is left and what comes next: notes and documents that say otherwise are older.\n${describePlan(plan, undefined, false)}`
    : `The plan of ${projectKey} is still being read. Say that, and that asking again in a minute shows it. Do not name what is built or what comes next from notes or documents: they are older than the plan.`;
}

/**
 * The project a sentence names: by the name it has in Loki, else by its
 * repository's ("Libhaven" is registered as Liberorbis).
 */
export function projectNamedIn(
  text: string,
  projects: ReadonlyArray<{ name: string; gitUrl?: string | null }>,
): string | null {
  const named = resolveProjectFromContext(
    text,
    undefined,
    projects.map((p) => p.name),
  );
  if (named) return named;
  const repoOf = (p: { gitUrl?: string | null }) => githubRepoPath(p.gitUrl)?.split("/")[1];
  const repo = resolveProjectFromContext(
    text,
    undefined,
    projects.flatMap((p) => repoOf(p) ?? []),
  );
  return (repo && projects.find((p) => repoOf(p) === repo)?.name) || null;
}
