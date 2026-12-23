/**
 * What the Terminal's opening screen does while a launch is in flight.
 *
 * POST /api/agent/launch answering 200 only means the command was queued.
 * On 21 Dec 2026 the page then sat on "Opening the session…" for over 50
 * seconds: the live status was ignored unless it was already failed, and
 * nothing timed out. A person waiting on that screen is owed the reason
 * and a way to try again.
 *
 * Pure: the opening screen reads the command poll and this decides.
 */
import type { DispatchLiveView } from "@/lib/dispatch-status";

/** How long a launch may sit unclaimed before the screen says so. A runner
 *  polls every two seconds; twenty is many misses, not a slow start. */
export const LAUNCH_UNCLAIMED_MS = 20_000;

/** How long a claimed launch may take to show its tab. A cloud lane clones
 *  a worktree and starts the CLI; the runner's own launch lease is 90 s. */
export const LAUNCH_START_MS = 90_000;

export type LaunchWaitKind = "waiting" | "failed";

export type LaunchWaitView = {
  kind: LaunchWaitKind;
  line: string;
  /** True when the unclaimed command should be cancelled so it cannot start
   *  later as a session nobody is waiting for. */
  cancelUnclaimed: boolean;
};

export function launchWaitView(input: {
  elapsedMs: number;
  status: DispatchLiveView | null;
  tabOpen: boolean;
}): LaunchWaitView {
  if (input.tabOpen) {
    return { kind: "waiting", line: "Opening the session…", cancelUnclaimed: false };
  }
  const status = input.status;
  if (status?.status === "failed" || status?.status === "gone") {
    return {
      kind: "failed",
      line: status.detail?.trim() || "The session could not open.",
      cancelUnclaimed: false,
    };
  }
  if (status?.held?.line) {
    const ahead = (status.held.position ?? 1) - 1;
    return {
      kind: "waiting",
      line:
        ahead > 0
          ? `${status.held.line} ${ahead === 1 ? "1 start is" : `${ahead} starts are`} ahead of it.`
          : status.held.line,
      cancelUnclaimed: false,
    };
  }

  const claimed =
    status?.claimed === true ||
    status?.status === "starting" ||
    status?.status === "working" ||
    status?.status === "delivered";
  if (!claimed && input.elapsedMs >= LAUNCH_UNCLAIMED_MS) {
    return {
      kind: "failed",
      line: "No runner picked this session up. Nothing was started.",
      cancelUnclaimed: true,
    };
  }
  if (claimed && input.elapsedMs >= LAUNCH_START_MS) {
    const refused = status?.detail?.trim();
    return {
      kind: "failed",
      line: refused
        ? `The tool failed to start: ${refused}`
        : "The runner picked this up, but the tool failed to start.",
      cancelUnclaimed: false,
    };
  }
  return {
    kind: "waiting",
    line: status?.held?.line ?? "Opening the session…",
    cancelUnclaimed: false,
  };
}
