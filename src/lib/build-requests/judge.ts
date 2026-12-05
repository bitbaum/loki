import { BUILD_REQUEST_FAILURES, BUILD_REQUESTS } from "@/config/build-requests";

/** What a build's verdict reads: the agent runs on its project since approval. */
export type BuildRun = { startedAt: Date; finishedAt: Date | null; outcome: string | null };

export type BuildVerdict = { to: "ready"; note: null } | { to: "failed"; note: string } | null;

/**
 * Is an approved (building) request done? Pure: the runs and the clock in, a
 * verdict or null (still building) out.
 *
 * - a run is still open → still building; the run reaper bounds its life
 *   (STALE_RUN_MINUTES) and the request follows the verdict it stamps;
 * - the latest run finished `success` → ready;
 * - the latest run finished any other way → failed, with what happened;
 * - no run since the approval and BUILD_REQUESTS.staleStartMinutes gone → failed,
 *   because an agent that never started is not going to.
 */
export function judgeBuild(input: {
  decidedAt: Date | null;
  runs: readonly BuildRun[];
  now: Date;
}): BuildVerdict {
  const { runs } = input;
  if (runs.some((r) => r.finishedAt === null)) return null;
  const latest = [...runs].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())[0];
  if (latest) {
    return latest.outcome === "success"
      ? { to: "ready", note: null }
      : { to: "failed", note: BUILD_REQUEST_FAILURES.runEnded(latest.outcome) };
  }
  const minutes = BUILD_REQUESTS.staleStartMinutes;
  // No decision time means nothing to measure from: treat as long overdue.
  const waited = input.decidedAt ? input.now.getTime() - input.decidedAt.getTime() : Infinity;
  return waited >= minutes * 60_000
    ? { to: "failed", note: BUILD_REQUEST_FAILURES.neverStarted(minutes) }
    : null;
}
