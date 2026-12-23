import type { SessionState } from "@/lib/execution-status";

/** A session's state as its dot and its word: one pair for the whole page. */
export const STATE_DOT: Record<SessionState, string> = {
  working: "ui-dot ui-dot-positive",
  waiting: "ui-dot ui-dot-warning",
  failed: "ui-dot ui-dot-negative",
  queued: "ui-dot ui-dot-neutral",
  idle: "ui-dot ui-dot-neutral",
  done: "ui-dot ui-dot-neutral",
};

export const STATE_WORD: Record<SessionState, string> = {
  working: "Working",
  waiting: "Asking you",
  failed: "Stopped with an error",
  queued: "Waiting for a place",
  idle: "Ready",
  done: "Finished",
};
