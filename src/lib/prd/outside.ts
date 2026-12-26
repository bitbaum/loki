/**
 * Changes that reached the product and that no plan knows of (R47): how a plan
 * drifts, whichever tool made them. A change is in the plan when it names an
 * item, when an item links it, or when it changed the plan's own file. Said
 * out loud with `PRD: none, <why>` it is not a drift, and upkeep (tests,
 * packages, documents) is never one. Pure.
 */
import { landings, pullNumberOf, type BranchCommit } from "./mirror";
import { bracketIds } from "./status";

export type OutsideChange = {
  title: string;
  number: number | null;
  url: string | null;
  at: string;
};
export type OutsidePlan = {
  days: number;
  /** Changes in that time that a plan should know of. */
  changes: number;
  /** Those it does not know of, newest first. */
  outside: OutsideChange[];
};

export const OUTSIDE_DAYS = 14;
const DAY_MS = 24 * 3_600_000;
/** What a person using the product can notice. */
const FOR_PEOPLE = /^(?:feat|fix|perf|refactor|hotfix)(?:\([^)]*\))?!?:\s*/i;
const UPKEEP = /^(?:[a-z]+(?:\([^)]*\))?!?:|Merge |Bump |Revert )/i;

export function outsidePlan(
  commits: readonly BranchCommit[] | null | undefined,
  input: { linked: ReadonlySet<number>; planCommits: readonly string[]; now: Date; days?: number },
): OutsidePlan | null {
  if (!commits) return null;
  const days = input.days ?? OUTSIDE_DAYS;
  const from = input.now.getTime() - days * DAY_MS;
  const landed = landings(commits);
  const onPlan = new Set(input.planCommits);
  // Work merged as several commits is one change: known when any of them is.
  const known = new Set<string>();
  const knows = (c: BranchCommit) =>
    (c.items?.length ?? 0) > 0 ||
    c.outside === true ||
    onPlan.has(c.sha) ||
    bracketIds(c.title).length > 0 ||
    input.linked.has(pullNumberOf(c.title) ?? -1);
  for (const c of commits) if (knows(c)) known.add(landed.get(c.sha)?.sha ?? c.sha);
  const recent = commits.filter(
    (c) =>
      c.date !== null &&
      Date.parse(c.date) > from &&
      !landed.has(c.sha) &&
      (FOR_PEOPLE.test(c.title) || !UPKEEP.test(c.title)),
  );
  return {
    days,
    changes: recent.length,
    outside: recent
      .filter((c) => !known.has(c.sha))
      .map((c) => ({
        title: c.title
          .replace(/\s*\(#\d+\)\s*$/, "")
          .replace(FOR_PEOPLE, "")
          .replace(/^./, (letter) => letter.toUpperCase()),
        number: pullNumberOf(c.title),
        url: c.url,
        at: new Date(c.date!).toISOString(),
      })),
  };
}

/** The Inbox line for a whole account; null when every plan knows its changes. */
export function outsideLine(
  projects: ReadonlyArray<{ project: string; read: OutsidePlan }>,
): { title: string; description: string; count: number } | null {
  const off = projects
    .filter((p) => p.read.outside.length > 0)
    .sort((a, b) => b.read.outside.length - a.read.outside.length);
  const count = off.reduce((n, p) => n + p.read.outside.length, 0);
  if (count === 0) return null;
  const all = projects.reduce((n, p) => n + p.read.changes, 0);
  const where = off.length === 1 ? off[0]!.project : `${off.length} projects`;
  return {
    title: `${count} of ${all} changes on ${where} are in no plan`,
    description: `In ${off[0]!.read.days} days. Most: ${off
      .slice(0, 3)
      .map((p) => `${p.project} ${p.read.outside.length}`)
      .join(", ")}. Open a project's plan to see them.`,
    count,
  };
}
