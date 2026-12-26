/** A browser at work says so every second. Longer than its patience with a
 *  restarting Loki (scripts/inspection-worker): it is gone. */
const BROWSER_GONE_MS = 5 * 60_000;

/**
 * The review's browser is gone and the review is not over: a restart of the
 * computer it ran on ended it, and the page said "No recent update" for ever.
 * A review with code in it goes on without a browser, so it is left alone.
 */
export function reviewWasCutOff(
  row: { status: string; mode: string; heartbeatAt: Date | null; createdAt: Date },
  nowMs: number,
  lifetimeMs: number,
): boolean {
  return (
    row.status === "running" &&
    (row.mode === "functional" || row.mode === "visual") &&
    row.heartbeatAt !== null &&
    nowMs - row.heartbeatAt.getTime() > BROWSER_GONE_MS &&
    nowMs - row.createdAt.getTime() < lifetimeMs
  );
}

export function reviewWaitReason(input: {
  workerState: string;
  heartbeatAt: Date | string | null;
  createdAt: Date | string;
  nowMs: number;
}): string | null {
  if (input.heartbeatAt) return null;
  const created = new Date(input.createdAt).getTime();
  if (input.nowMs - created < 30_000) return null;
  if (input.workerState === "queued" || input.workerState === "starting") {
    return "The review browser has not opened in 30 seconds. The runner may be down, the browser may be missing, or the site may be unreachable.";
  }
  return null;
}
