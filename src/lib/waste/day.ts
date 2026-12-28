/**
 * What a whole day wasted (PRD compute-continuity R957). model.ts sees one run
 * that goes on for nothing; this sees the habit behind many, which no single
 * run shows:
 *
 *   stopped-halfway   long checks of unfinished work, stopped by the next push
 *   same-update       one automatic update tested over and over in many projects
 *   always-fails      a timer whose check has failed every time for days
 *
 * A failed check of somebody's work is not waste: finding the fault is its job.
 *
 * Every finding is one sentence with what it cost, and one press that sends an
 * AI tool to change the cause. Pure: the caller reads GitHub (day-read.ts).
 */
import { lostWords, type CheckRun, type Waste } from "./model";

export type DayProject = {
  id: string;
  key: string;
  /** The last 24 hours. */
  runs: readonly CheckRun[];
  /** Runs a timer started, back over the last weeks. */
  timed: readonly CheckRun[];
};

const HOUR = 3_600_000;
/** Less than this in a day is not worth a person's attention. */
const WORTH_MS = HOUR;
/** One update in this many projects is made by a machine, not by a person. */
const MANY_PROJECTS = 5;
/** This often in a row, over at least two days: not a bad night. */
const FAILS = 3;
const FAILS_OVER_MS = 2 * 24 * HOUR;
/** A person decides about a few things, not about a list. */
const MOST = 3;

/** One reading that needs every project; a day with a gap closes nothing. */
export const ALL_PROJECTS = "all-projects";

const took = (run: CheckRun) =>
  run.endedAt ? Math.max(0, Date.parse(run.endedAt) - Date.parse(run.startedAt)) : 0;
const total = (runs: readonly CheckRun[]) => runs.reduce((ms, r) => ms + took(r), 0);

const RULES =
  "Read how its checks are set up first, and change only the cause. Never remove a check, and never skip one before a merge. Open one pull request that says what it saves in a day.";

function stoppedHalfway(p: DayProject): (Waste & { lost: number }) | null {
  const stopped = p.runs.filter((r) => r.event === "pull_request" && r.conclusion === "cancelled");
  const lost = total(stopped);
  if (lost < WORTH_MS) return null;
  return {
    key: `stopped-halfway:${p.id}`,
    source: `project:${p.id}`,
    projectKey: p.key,
    lost,
    title: `${p.key} lost ${lostWords(lost)} of checking in a day: ${stopped.length} checks were stopped halfway because newer work came in.`,
    why: "The long tests can wait until a change is marked finished. The short ones still run on every push.",
    act: {
      do: "have-fixed",
      project: p.key,
      task: `In the last 24 hours ${stopped.length} GitHub checks of pull requests in this project were cancelled by a newer push, after ${lostWords(lost)} of running. Let the long jobs run only once a pull request is ready for review (not a draft), and tell AI tools in AGENTS.md to open drafts while they work and to push finished work together. ${RULES}`,
    },
  };
}

function sameUpdate(projects: readonly DayProject[]): (Waste & { lost: number }) | null {
  const byBranch = new Map<string, Array<{ project: DayProject; runs: CheckRun[] }>>();
  for (const project of projects) {
    const own = new Map<string, CheckRun[]>();
    for (const r of project.runs)
      if (r.event === "pull_request" && r.branch)
        own.set(r.branch, [...(own.get(r.branch) ?? []), r]);
    for (const [branch, runs] of own)
      byBranch.set(branch, [...(byBranch.get(branch) ?? []), { project, runs }]);
  }
  const found = [...byBranch].flatMap(([branch, all]) => {
    const again = all.filter(({ runs }) => new Set(runs.map((r) => r.tree)).size > 1);
    if (again.length < MANY_PROJECTS) return [];
    // The newest version had to be tested; what came before it was replaced.
    const lost = again.reduce((ms, { runs }) => {
      const newest = runs.reduce((a, b) => (b.id > a.id ? b : a)).tree;
      return ms + total(runs.filter((r) => r.tree !== newest));
    }, 0);
    return lost < WORTH_MS ? [] : [{ branch, all, again, lost }];
  });
  const worst = found.sort((a, b) => b.lost - a.lost)[0];
  if (!worst) return null;
  const { branch, all, again, lost } = worst;
  // "fleet/internal-currency" is made by the project "fleet", when there is one.
  const maker =
    projects.find((p) => p.key.toLowerCase() === branch.split("/")[0]!.toLowerCase()) ??
    [...all].sort((a, b) => total(b.runs) - total(a.runs))[0]!.project;
  const runs = all.reduce((n, a) => n + a.runs.length, 0);
  return {
    key: `same-update:${branch}`,
    source: ALL_PROJECTS,
    projectKey: maker.key,
    lost,
    title: `One automatic update was tested more than once in ${again.length} projects: ${runs} checks in a day, ${lostWords(lost)} of them for versions that were replaced.`,
    why: "Sending the update once a night tests it once and still reaches every project within a day.",
    act: {
      do: "have-fixed",
      project: maker.key,
      task: `The branch "${branch}" is pushed by a machine to ${all.length} projects, several times a day. In the last 24 hours that caused ${runs} GitHub checks, ${lostWords(lost)} of them for versions replaced the same day. Find the job that pushes it (it may be in another repository: then say which) and let it run once a night, with a way to start it by hand. ${RULES}`,
    },
  };
}

function alwaysFails(p: DayProject): Waste[] {
  const byFlow = new Map<number, CheckRun[]>();
  for (const r of p.timed)
    if (r.conclusion === "success" || r.conclusion === "failure")
      byFlow.set(r.workflowId, [...(byFlow.get(r.workflowId) ?? []), r]);
  return [...byFlow.values()].flatMap((runs) => {
    const newestFirst = [...runs].sort((a, b) => b.id - a.id);
    const good = newestFirst.findIndex((r) => r.conclusion === "success");
    const bad = good < 0 ? newestFirst : newestFirst.slice(0, good);
    const [last, first] = [bad[0], bad.at(-1)];
    if (!last || !first || bad.length < FAILS) return [];
    if (Date.parse(last.createdAt) - Date.parse(first.createdAt) < FAILS_OVER_MS) return [];
    const since = first.createdAt.slice(0, 10);
    // Never seen to pass: it may have failed before the oldest run GitHub listed.
    const times = `${good < 0 ? "at least " : ""}${bad.length} times`;
    return [
      {
        key: `always-fails:${p.id}:${last.workflowId}`,
        source: `project:${p.id}`,
        projectKey: p.key,
        title: `“${last.workflow}” in ${p.key} runs by itself and has failed ${times} in a row since ${since}.`,
        why: "A check that is always red tells nobody anything. What it found can be fixed, or the check can.",
        act: {
          do: "have-fixed" as const,
          project: p.key,
          task: `The scheduled GitHub workflow "${last.workflow}" has failed ${times} in a row since ${since}. Read its last log. When it found something real, fix that; when the check itself is wrong, fix the check. Do not switch it off. Open one pull request, or say plainly what only the owner can do.`,
        },
      },
    ];
  });
}

/** The few things worth deciding about, the most expensive first. */
export function wasteOfTheDay(projects: readonly DayProject[]): Waste[] {
  const costly = [
    ...projects.flatMap((p) => stoppedHalfway(p) ?? []),
    ...[sameUpdate(projects) ?? []].flat(),
  ]
    .sort((a, b) => b.lost - a.lost)
    .map(({ lost: _lost, ...waste }) => waste);
  return [...costly, ...projects.flatMap(alwaysFails)].slice(0, MOST);
}
