/**
 * GitHub Actions runs as compute (R94, R110). Status comes from the Actions
 * API, never from a label alone.
 */
export type CiJob = {
  id: number;
  name: string;
  repo: string;
  pr: number | null;
  status: string;
  conclusion: string | null;
  runner: string | null;
  startedAt: string | null;
  htmlUrl: string | null;
  /** Which of its parts failed or run now, by name; absent while not read. */
  failed?: string[];
  running?: string[];
  /** The failed parts' own ids, to read which tests failed. */
  failedIds?: number[];
  /** Said when its pull request goes somewhere other than the main branch (R91). */
  baseWarning?: string | null;
};

const CI_SHOWN = 6;

const isLive = (job: Pick<CiJob, "conclusion">) => !job.conclusion;

/** The ones Compute shows: what runs or waits now first, then the latest. */
export function shownCiJobs<T extends Pick<CiJob, "conclusion" | "startedAt">>(
  jobs: readonly T[],
): T[] {
  return [...jobs]
    .sort(
      (a, b) =>
        Number(isLive(b)) - Number(isLive(a)) ||
        (b.startedAt ?? "").localeCompare(a.startedAt ?? ""),
    )
    .slice(0, CI_SHOWN);
}

const isFailed = (p: { conclusion?: string | null }) =>
  p.conclusion === "failure" || p.conclusion === "timed_out";

/** A run's own parts, from the Actions API: which failed, which run, and where. */
export function withCiParts(
  job: CiJob,
  parts: ReadonlyArray<{
    id?: number;
    name?: string;
    status?: string;
    conclusion?: string | null;
    runner_name?: string | null;
  }>,
): CiJob {
  const named = (keep: (p: (typeof parts)[number]) => boolean) =>
    parts.flatMap((p) => (p.name && keep(p) ? [p.name] : []));
  const runners = new Set(parts.flatMap((p) => (p.runner_name ? [p.runner_name] : [])));
  // GitHub numbers its own machines anew for every job: one name for all of
  // them. A machine of the person's own is named as they named it.
  const own = [...runners].filter((r) => !/^GitHub Actions \d+$/.test(r));
  return {
    ...job,
    failed: named(isFailed),
    failedIds: parts.flatMap((p) => (p.id && p.name && isFailed(p) ? [p.id] : [])),
    running: named((p) => p.status === "in_progress"),
    runner: own.length ? own.join(", ") : job.runner,
  };
}

export function ciJobFromRun(
  repo: string,
  run: {
    id?: number;
    name?: string;
    status?: string;
    conclusion?: string | null;
    html_url?: string;
    run_started_at?: string;
    pull_requests?: Array<{ number?: number; base?: { ref?: string } }>;
    referenced_workflows?: unknown;
  },
  runner: string | null,
): CiJob | null {
  if (!run.id || !run.name) return null;
  return {
    id: run.id,
    name: run.name,
    repo,
    pr: run.pull_requests?.[0]?.number ?? null,
    baseWarning: unexpectedBase(run.pull_requests?.[0]?.base?.ref),
    status: run.status ?? "unknown",
    conclusion: run.conclusion ?? null,
    runner,
    startedAt: run.run_started_at ?? null,
    htmlUrl: run.html_url ?? null,
  };
}

/** Older repositories call their main branch master. */
const MAIN_BRANCHES = new Set(["main", "master"]);

export function unexpectedBase(base: string | null | undefined): string | null {
  if (!base || MAIN_BRANCHES.has(base)) return null;
  return `goes into ${base}, not main`;
}
