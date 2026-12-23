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
