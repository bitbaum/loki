/**
 * The CI result of single commits, with the person's own GitHub sign-in
 * (R138.3). Only the last commit of a push gets a run, so "none" is an
 * ordinary answer. A finished result never changes and is read once.
 */
import type { AskGithub } from "@/lib/ci-checks-read";
import type { CommitChecks } from "./outcome";

const finished = new Map<string, CommitChecks>();
const KEEP = 1000;
const AT_ONCE_MAX = 12;

/** One word for all of a commit's check runs. */
export function checksState(
  runs: ReadonlyArray<{ status?: unknown; conclusion?: unknown }>,
): Exclude<CommitChecks, null> {
  if (runs.length === 0) return "none";
  const bad = new Set(["failure", "timed_out", "startup_failure", "action_required"]);
  if (runs.some((r) => bad.has(String(r.conclusion)))) return "failed";
  if (runs.some((r) => r.status !== "completed")) return "running";
  // Cancelled or skipped alone says nothing about the work.
  return runs.some((r) => r.conclusion === "success") ? "passed" : "none";
}

/** For the newest few of `shas`; a commit GitHub was not asked about is absent. */
export async function readCommitChecks(
  ask: AskGithub | null,
  repo: string | null,
  shas: readonly string[],
): Promise<Map<string, CommitChecks>> {
  const out = new Map<string, CommitChecks>();
  if (!ask || !repo) return out;
  await Promise.all(
    [...new Set(shas)].slice(0, AT_ONCE_MAX).map(async (sha) => {
      const key = `${repo}@${sha}`;
      const had = finished.get(key);
      if (had) return void out.set(sha, had);
      try {
        const res = await ask(`${repo}/commits/${sha}/check-runs?per_page=100`);
        if (!res.ok) return;
        const body = (await res.json()) as { check_runs?: Array<Record<string, unknown>> };
        const state = checksState(body.check_runs ?? []);
        out.set(sha, state);
        if (state === "passed" || state === "failed") {
          if (finished.size >= KEEP) finished.delete(finished.keys().next().value!);
          finished.set(key, state);
        }
      } catch {
        // Not read: the page says nothing about it.
      }
    }),
  );
  return out;
}
