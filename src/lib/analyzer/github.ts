/**
 * Read one repository's changes and runs from GitHub into the analyzer's
 * records (lib/analyzer/model). Reads only; a token that cannot read the
 * repository gives an error, never an empty report that looks like good news.
 *
 * Requests per report: 1 for the repository, up to 2 pages of pull requests,
 * up to 5 pages of runs, and one per run whose jobs a finding needs (bounded
 * below). Well inside 5,000 an hour.
 */
import { GITHUB_API_BASE } from "@/lib/github-api";
import type { Change, Job, Run } from "./model";

const MAX_RUN_PAGES = 5;
const MAX_JOB_READS = 80;
const PASSING_SAMPLE = 5;

export class GithubReadError extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`GitHub answered ${status} for ${path}`);
  }
}

type Fetcher = (path: string) => Promise<unknown>;

export const githubFetcher =
  (token: string): Fetcher =>
  async (path) => {
    const res = await fetch(`${GITHUB_API_BASE}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      cache: "no-store",
    });
    if (!res.ok) throw new GithubReadError(res.status, path.split("?")[0]!);
    return res.json();
  };

type ApiPull = {
  number: number;
  title: string;
  html_url: string;
  created_at: string;
  merged_at: string | null;
  closed_at: string | null;
  merge_commit_sha: string | null;
  head: { ref: string };
};
type ApiRun = {
  id: number;
  name: string;
  event: string;
  head_sha: string;
  head_branch: string | null;
  status: string;
  conclusion: string | null;
  created_at: string;
  run_started_at: string | null;
  updated_at: string;
  run_attempt: number;
  html_url: string;
};
type ApiJob = {
  name: string;
  conclusion: string | null;
  created_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  steps?: Array<{
    name: string;
    conclusion: string | null;
    started_at: string | null;
    completed_at: string | null;
  }>;
};

const toRun = (r: ApiRun): Run => ({
  id: r.id,
  workflow: r.name,
  sha: r.head_sha,
  conclusion: r.status === "completed" ? r.conclusion : null,
  startedAt: r.run_started_at ?? r.created_at,
  endedAt: r.status === "completed" ? r.updated_at : null,
  attempt: r.run_attempt,
  url: r.html_url,
});

const toJob = (j: ApiJob): Job => ({
  name: j.name,
  conclusion: j.conclusion,
  queuedAt: j.created_at,
  startedAt: j.started_at,
  endedAt: j.completed_at,
  steps: (j.steps ?? []).map((s) => {
    const d = (Date.parse(s.completed_at ?? "") - Date.parse(s.started_at ?? "")) / 1000;
    return {
      name: s.name,
      seconds: Number.isFinite(d) && d >= 0 ? d : null,
      failed: s.conclusion === "failure",
    };
  }),
});

export async function readChanges(
  get: Fetcher,
  repo: string,
  window: { from: string; to: string },
): Promise<{ changes: Change[]; isPrivate: boolean | null }> {
  const info = (await get(`/repos/${repo}`)) as { private?: boolean };

  const pulls: ApiPull[] = [];
  for (let page = 1; page <= 2; page++) {
    const batch = (await get(
      `/repos/${repo}/pulls?state=all&sort=created&direction=desc&per_page=100&page=${page}`,
    )) as ApiPull[];
    pulls.push(...batch.filter((p) => p.created_at >= window.from));
    if (batch.length < 100 || batch.at(-1)!.created_at < window.from) break;
  }

  const runs: ApiRun[] = [];
  for (let page = 1; page <= MAX_RUN_PAGES; page++) {
    const batch = (
      (await get(
        `/repos/${repo}/actions/runs?per_page=100&page=${page}&created=${encodeURIComponent(`>=${window.from}`)}`,
      )) as { workflow_runs: ApiRun[] }
    ).workflow_runs;
    runs.push(...batch);
    if (batch.length < 100) break;
  }
  const oldestFirst = (a: Run, b: Run) => a.startedAt.localeCompare(b.startedAt);

  const changes: Change[] = pulls.map((p) => ({
    number: p.number,
    title: p.title,
    url: p.html_url,
    openedAt: p.created_at,
    mergedAt: p.merged_at,
    closedAt: p.closed_at,
    before: runs
      .filter(
        (r) =>
          r.event === "pull_request" &&
          r.head_branch === p.head.ref &&
          r.created_at >= p.created_at &&
          (!p.closed_at || r.created_at <= p.closed_at),
      )
      .map(toRun)
      .sort(oldestFirst),
    after: p.merged_at
      ? runs
          .filter((r) => r.event !== "pull_request" && r.head_sha === p.merge_commit_sha)
          .map(toRun)
          .sort(oldestFirst)
      : [],
  }));

  // Jobs only where a finding names one: every failure, and a few passing
  // checks to see where a normal run spends its time.
  const all = changes.flatMap((c) => [...c.before, ...c.after]);
  const passing = changes
    .flatMap((c) => c.before.filter((r) => r.conclusion === "success"))
    .slice(0, PASSING_SAMPLE);
  const wanted = [...passing, ...all.filter((r) => r.conclusion === "failure")].slice(
    0,
    MAX_JOB_READS,
  );
  await Promise.all(
    wanted.map(async (r) => {
      const body = (await get(`/repos/${repo}/actions/runs/${r.id}/jobs?per_page=100`)) as {
        jobs: ApiJob[];
      };
      r.jobs = body.jobs.map(toJob);
    }),
  );

  return { changes, isPrivate: typeof info.private === "boolean" ? info.private : null };
}
