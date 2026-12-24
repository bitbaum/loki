import type { SessionState } from "@/lib/execution-status";

export { sessionStateWord } from "@/lib/session-row";

/** A session's state as its dot: one for the whole page. */
export const STATE_DOT: Record<SessionState, string> = {
  working: "ui-dot ui-dot-positive",
  waiting: "ui-dot ui-dot-warning",
  failed: "ui-dot ui-dot-negative",
  queued: "ui-dot ui-dot-neutral",
  idle: "ui-dot ui-dot-neutral",
  done: "ui-dot ui-dot-neutral",
};
