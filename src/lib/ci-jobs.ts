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
};

export function ciJobFromRun(
  repo: string,
  run: {
    id?: number;
    name?: string;
    status?: string;
    conclusion?: string | null;
    html_url?: string;
    run_started_at?: string;
    pull_requests?: Array<{ number?: number }>;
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
    status: run.status ?? "unknown",
    conclusion: run.conclusion ?? null,
    runner,
    startedAt: run.run_started_at ?? null,
    htmlUrl: run.html_url ?? null,
  };
}

export function unexpectedBase(base: string | null | undefined, expected = "main"): string | null {
  if (!base) return null;
  if (base === expected) return null;
  return `This pull request goes into ${base}, not ${expected}.`;
}
