import type { SessionStatus } from "@/lib/session-status";

/**
 * One dot per status, the same in the list, on the tab, in the header and in
 * the side pane: a pulse while it works, amber when it waits on you or went
 * quiet, red when it stopped with an error, green when it finished, grey when
 * nothing happens. Colour is never the only signal: the words stand beside it.
 */
export const SESSION_STATUS_DOT: Record<SessionStatus, string> = {
  working: "ui-term-live-dot ui-term-status-working",
  "needs-you": "ui-term-live-dot ui-term-live-dot-warn",
  stalled: "ui-term-live-dot ui-term-live-dot-warn",
  failed: "ui-term-live-dot ui-term-live-dot-bad",
  queued: "ui-term-live-dot",
  done: "ui-term-live-dot ui-term-live-dot-on",
  idle: "ui-term-live-dot",
};
