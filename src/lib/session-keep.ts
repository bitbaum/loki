/**
 * Why a session must not be closed by anything but a person.
 *
 * Loki closes sessions by itself in four places: a one-off's tab when its run
 * closes, a finished one-off after its idle timeout, any session quiet for
 * hours, and the longest-idle one when the builder is full. Each asked only
 * "has it printed lately?". A session waiting its turn at the heavy-step lock
 * prints nothing, so it looked idle: on 2026-12-05 a lane with 144 uncommitted
 * files was closed while it waited for another lane's verify.
 *
 * One rule, asked by all four before they close anything:
 *
 * - it is waiting for the heavy-step lock, or holds it: it is at work;
 * - a command it started is still running (a verify in the background, a
 *   build): it is at work though it prints nothing (lib/session-watch);
 * - its own work folder has uncommitted changes, or commits that are on no
 *   remote: closing it would strand the work with nobody left to ship it.
 *
 * A person closing a tab is not asked: that is their decision.
 * The facts come from the builder (desktop/src/main/session-work).
 */
export type SessionKeepReason =
  "lock-wait" | "lock-held" | "command-running" | "uncommitted" | "unpushed";

export interface SessionKeepFacts {
  /** A fresh waiter record at the heavy-step lock. */
  waitingForLock?: boolean;
  /** It is the lock's owner. */
  holdsLock?: boolean;
  /** A command the agent started is still running (its own watcher's record). */
  commandRunning?: boolean;
  /** Changed or new files in its own work folder (git status). */
  uncommitted?: number;
  /** Commits on its branch that no remote has. */
  unpushed?: number;
}

/** The reason to keep the session open, or null when it may be closed. Pure. */
export function sessionKeepReason(facts: SessionKeepFacts): SessionKeepReason | null {
  if (facts.holdsLock) return "lock-held";
  if (facts.waitingForLock) return "lock-wait";
  if (facts.commandRunning) return "command-running";
  if ((facts.uncommitted ?? 0) > 0) return "uncommitted";
  if ((facts.unpushed ?? 0) > 0) return "unpushed";
  return null;
}

export const SESSION_KEEP_REASONS: readonly SessionKeepReason[] = [
  "lock-wait",
  "lock-held",
  "command-running",
  "uncommitted",
  "unpushed",
];

export function isSessionKeepReason(v: unknown): v is SessionKeepReason {
  return typeof v === "string" && (SESSION_KEEP_REASONS as readonly string[]).includes(v);
}

/** What the session list says about a session that is kept open. */
export const SESSION_KEEP_LINE: Record<SessionKeepReason, string> = {
  "lock-wait": "Waiting its turn for a heavy step",
  "lock-held": "Running a heavy step",
  "command-running": "Running a command it started",
  uncommitted: "Kept open: it has changes that are not committed",
  unpushed: "Kept open: it has commits that are not pushed",
};

/**
 * What a run's progress line says while its session is quiet and at work: a
 * quiet screen with a reason. These reasons are also what a run's beat
 * carries as `busy` (lib/run-progress RUN_BUSY): such a run is not idle.
 */
export const HEAVY_STEP_PROGRESS: Record<"lock-wait" | "lock-held" | "command-running", string> = {
  "lock-wait": "Waiting its turn for a heavy step (typecheck, lint or tests)",
  "lock-held": "Running a heavy step (typecheck, lint or tests)",
  "command-running": "Running a command in the background",
};

/**
 * How long a session whose automatic close was put off must be free and
 * quiet before it is closed after all.
 */
export const DEFERRED_CLOSE_QUIET_MS = 30 * 60_000;

/**
 * Of the sessions whose close was put off, the ones to close now: nothing
 * holds them any more and they have been quiet for DEFERRED_CLOSE_QUIET_MS.
 * A session that printed since is at work again and is left alone. Pure.
 */
export function deferredClosesDue(input: {
  now: number;
  deferred: ReadonlyArray<{
    tab: string;
    keep: SessionKeepReason | null;
    lastActivityAt?: number;
  }>;
  quietMs?: number;
}): string[] {
  const quiet = input.quietMs ?? DEFERRED_CLOSE_QUIET_MS;
  return input.deferred
    .filter(
      (d) =>
        d.keep === null &&
        typeof d.lastActivityAt === "number" &&
        input.now - d.lastActivityAt >= quiet,
    )
    .map((d) => d.tab);
}
