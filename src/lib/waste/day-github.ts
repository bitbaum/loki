/** A day of GitHub, as the rules for a day read it (day.ts). Two questions per project. */
import type { AskGithub } from "@/lib/ci-checks-read";
import type { DayProject } from "./day";
import { toCheckRuns } from "./github";
import type { CheckRun } from "./model";

const DAY = 24 * 60 * 60_000;
const PAGE = 100;
/** 500 runs of one project in a day say enough. */
const PAGES = 5;
const AT_ONCE = 6;

async function runsOfDay(ask: AskGithub, repo: string, since: string): Promise<CheckRun[] | null> {
  const runs: CheckRun[] = [];
  for (let page = 1; page <= PAGES; page++) {
    const res = await ask(
      `${repo}/actions/runs?per_page=${PAGE}&page=${page}&created=${encodeURIComponent(`>=${since}`)}`,
    );
    if (!res.ok) return null;
    const read = toCheckRuns(await res.json());
    runs.push(...read);
    if (read.length < PAGE) break;
  }
  return runs;
}

/** Every project that could be read, and whether that was all of them. */
export async function readDay(
  ask: AskGithub,
  projects: ReadonlyArray<{ id: string; key: string; repo: string }>,
  now: number,
): Promise<{ projects: DayProject[]; whole: boolean }> {
  const since = new Date(now - DAY).toISOString();
  const read: DayProject[] = [];
  for (let i = 0; i < projects.length; i += AT_ONCE) {
    const some = await Promise.all(
      projects.slice(i, i + AT_ONCE).map(async ({ id, key, repo }) => {
        try {
          const [runs, res] = await Promise.all([
            runsOfDay(ask, repo, since),
            ask(`${repo}/actions/runs?per_page=${PAGE}&event=schedule`),
          ]);
          return runs && res.ok ? [{ id, key, runs, timed: toCheckRuns(await res.json()) }] : [];
        } catch {
          // Not read: what was said about it before stays.
          return [];
        }
      }),
    );
    read.push(...some.flat());
  }
  return { projects: read, whole: read.length === projects.length };
}
