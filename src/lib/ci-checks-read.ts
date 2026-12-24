/**
 * One pull request's checks from GitHub with the person's own sign-in (R94):
 * what each does, on which runner, and the tests that failed by name.
 */
import { failedTestsIn } from "@/lib/ci-failed-tests";
import { GITHUB_API_BASE } from "@/lib/github-api";

export type PullCheck = {
  id: number;
  name: string;
  state: "passed" | "failed" | "running" | "waiting" | "skipped";
  startedAt: string | null;
  runner: string | null;
  failedTests: string[];
};
export type PullChecks = {
  base: string;
  branch: string | null;
  defaultBranch: string | null;
  openedAt: string | null;
  mergedAt: string | null;
  labels: string[];
  checks: PullCheck[];
};

export type AskGithub = (path: string) => Promise<Response>;

export const githubAsk =
  (token: string): AskGithub =>
  (path) =>
    fetch(`https://api.github.com/repos/${path}`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(8000),
    });

export type AskGraph = (query: string, variables: Record<string, string>) => Promise<Response>;

/** The same sign-in, for questions about many commits at once. */
export const githubGraph =
  (token: string): AskGraph =>
  (query, variables) =>
    fetch(`${GITHUB_API_BASE}/graphql`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15_000),
    });

/** A finished job's log never changes, so its names are read once. */
const known = new Map<string, string[]>();
const KEEP = 300;
/** The failures are near the end; a log can be tens of megabytes. */
const LOG_TAIL = 2_000_000;

export async function failedTestsOfJob(
  ask: AskGithub,
  repo: string,
  jobId: number,
): Promise<string[]> {
  const key = `${repo}#${jobId}`;
  const had = known.get(key);
  if (had) return had;
  try {
    const res = await ask(`${repo}/actions/jobs/${jobId}/logs`);
    if (!res.ok) return [];
    const names = failedTestsIn((await res.text()).slice(-LOG_TAIL));
    if (known.size >= KEEP) known.delete(known.keys().next().value!);
    known.set(key, names);
    return names;
  } catch {
    return [];
  }
}

const text = (v: unknown) => (typeof v === "string" && v ? v : null);

export async function readPullChecks(
  ask: AskGithub,
  repo: string,
  pr: number,
): Promise<PullChecks | null> {
  const res = await ask(`${repo}/pulls/${pr}`);
  if (!res.ok) return null;
  const pull = (await res.json()) as {
    base?: { ref?: string; repo?: { default_branch?: string } };
    head?: { sha?: string; ref?: string };
    created_at?: string;
    merged_at?: string | null;
    labels?: Array<{ name?: string }>;
  };
  const sha = text(pull.head?.sha);
  const runs = sha ? await ask(`${repo}/commits/${sha}/check-runs?per_page=100`) : null;
  const body = (runs?.ok ? await runs.json() : {}) as {
    check_runs?: Array<Record<string, unknown> & { app?: { slug?: string } }>;
  };
  const checks = await Promise.all(
    (body.check_runs ?? []).map(async (c): Promise<PullCheck> => {
      const done = c.status === "completed";
      const conclusion = text(c.conclusion);
      const state: PullCheck["state"] = !done
        ? c.status === "in_progress"
          ? "running"
          : "waiting"
        : conclusion === "success"
          ? "passed"
          : conclusion === "skipped" || conclusion === "neutral" || conclusion === "cancelled"
            ? "skipped"
            : "failed";
      const id = Number(c.id);
      const isJob = c.app?.slug === "github-actions";
      const told = isJob && (state === "failed" || state === "running");
      const job = told ? await ask(`${repo}/actions/jobs/${id}`).catch(() => null) : null;
      const runner = job?.ok
        ? text(((await job.json()) as { runner_name?: unknown }).runner_name)
        : null;
      return {
        id,
        name: text(c.name) ?? "check",
        state,
        startedAt: text(c.started_at),
        runner: runner && /^GitHub Actions \d+$/.test(runner) ? "GitHub's own computer" : runner,
        failedTests: isJob && state === "failed" ? await failedTestsOfJob(ask, repo, id) : [],
      };
    }),
  );
  const rank = { failed: 0, running: 1, waiting: 2, passed: 3, skipped: 4 } as const;
  return {
    base: text(pull.base?.ref) ?? "",
    branch: text(pull.head?.ref),
    defaultBranch: text(pull.base?.repo?.default_branch),
    openedAt: text(pull.created_at),
    mergedAt: text(pull.merged_at),
    labels: (pull.labels ?? []).flatMap((l) => (l.name ? [l.name] : [])),
    checks: checks.sort((a, b) => rank[a.state] - rank[b.state] || a.name.localeCompare(b.name)),
  };
}
