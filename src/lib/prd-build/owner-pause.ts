/**
 * The owner pauses a PRD build, and says go on (redesign PRD 0A.5, item
 * R5.3). Pure: what the build's mark becomes, and which open run a tab's
 * build is.
 *
 * A pause is recorded on the build first and the session is told second. The
 * record is what makes it a pause: the watchdog resumes a build that has gone
 * quiet (0A.2), and a build that stopped because its owner asked would look
 * exactly like one that stalled. With the mark, the watchdog leaves it alone
 * until its owner says go on.
 */
import { baseProjectKey } from "@/lib/run-tab";
import type { PrdBuildMark } from "@/db/schema/orchestration-runs";

export function markPausedByOwner(mark: PrdBuildMark, now: number): PrdBuildMark {
  // Whatever the watchdog had planned for it is dropped: nothing is due.
  return { ...mark, pausedByOwnerAt: now, nextAt: null, nextWhy: null, toldOwnerAt: null };
}

export function markGoOn(mark: PrdBuildMark): PrdBuildMark {
  return { ...mark, pausedByOwnerAt: null };
}

type BuildRun<R> = R & { payload: { prdBuild: PrdBuildMark } };

/** Every open build of one project's PRD, among one person's open runs: "Pause the whole build". */
export function buildRunsOfPrd<R extends { payload: { prdBuild?: PrdBuildMark } | null }>(
  runs: readonly R[],
  slug: string,
  project: string,
): BuildRun<R>[] {
  const key = project.trim().toLowerCase();
  return runs.filter((r): r is BuildRun<R> => {
    const mark = r.payload?.prdBuild;
    return mark?.slug === slug && baseProjectKey(mark.tab).toLowerCase() === key;
  });
}

/** The open PRD build in a tab, among one person's open runs; null when there is none. */
export function buildRunInTab<R extends { payload: { prdBuild?: PrdBuildMark } | null }>(
  runs: readonly R[],
  tab: string,
): (R & { payload: { prdBuild: PrdBuildMark } }) | null {
  const want = tab.trim().toLowerCase();
  const found = runs.find((r) => r.payload?.prdBuild?.tab.toLowerCase() === want);
  return (found as (R & { payload: { prdBuild: PrdBuildMark } }) | undefined) ?? null;
}
