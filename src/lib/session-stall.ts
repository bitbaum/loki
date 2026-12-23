/**
 * The two things a person can do about a session that went quiet in the
 * middle of its work (R39): from the terminal, the Inbox or the notification
 * itself. One wording and one set of keys. Client-safe.
 */
export const STALL_ACTS = ["nudge", "cancel"] as const;
export type StallAct = (typeof STALL_ACTS)[number];

/** Which session a stall alert is about; travels in the alert and the push. */
export type StalledSession = { tab: string; channel: "cloud" | "local" };

export const STALL_LABEL: Record<StallAct, string> = {
  nudge: "Nudge",
  cancel: "Cancel the stuck call",
};
export const STALL_SENT: Record<StallAct, string> = {
  nudge: "Asked it what is blocking it.",
  cancel: "Stopped the stuck call. The session is still open.",
};
export const STALL_OVER = "It is working again, so nothing was sent.";

export const NUDGE_WORDS = "Please check the current step and tell me what is blocking it.";
export const CANCEL_KEY = "\u0003";

export function stalledSessionOf(metadata: unknown): StalledSession | null {
  const s = (metadata as { stall?: unknown } | null)?.stall as Partial<StalledSession> | undefined;
  return s && typeof s.tab === "string" && (s.channel === "cloud" || s.channel === "local")
    ? { tab: s.tab, channel: s.channel }
    : null;
}
