/**
 * What the Terminal says while a builder opens a screen, and when it gives up.
 *
 * Why: on 2026-12-07 the owner lay down with the laptop on and opened
 * Terminal on the phone. "Opening the terminal…" spun with no end, under a
 * header saying "connecting…", while the laptop's builder was connected but
 * not answering (it reported presence and timed out on every read). Nothing
 * said so and nothing offered a way on. The owner's rule: a wait has an end,
 * and the end says what happened and what to press.
 *
 * Request-free and DOM-free, so the timing rules are tested on their own
 * (scripts/test/terminal-wait.ts) and the component only draws them.
 */
import type { BuilderChannel } from "@/lib/event-stream-types";

/** After this long a wait says it is slow and shows the ways on. */
export const WAIT_SLOW_MS = 6_000;
/** After this long the builder has not answered: the wait ends. */
export const WAIT_GIVE_UP_MS = 20_000;
/** One request to the app may take this long before it counts as no answer. */
export const WAIT_REQUEST_TIMEOUT_MS = 10_000;
/** The builder said "open" but the screen never came: end after this long. */
export const WAIT_OPEN_UNLISTED_MS = 10_000;

export type TerminalWaitPhase =
  /** Asked, waiting, still within a normal wait. */
  | "opening"
  /** Still waiting, longer than a normal wait: say so, offer the ways on. */
  | "slow"
  /** The builder did not answer in time. */
  | "no-answer"
  /** The builder said it opened the screen, then never sent it. */
  | "no-screen"
  /** The builder answered with an error. */
  | "error";

/** Pure: which phase a wait is in from what is known about it. */
export function terminalWaitPhase(input: {
  /** ms since the screen was asked for. */
  elapsedMs: number;
  /** What the builder said last. */
  answer: "none" | "open" | "failed";
  /** ms since the builder said "open" (when it did). */
  openForMs?: number;
  /** The open screen is in the builder's session list. */
  listed: boolean;
}): TerminalWaitPhase {
  if (input.answer === "failed") return "error";
  if (input.answer === "open") {
    if (input.listed) return "opening";
    return (input.openForMs ?? 0) >= WAIT_OPEN_UNLISTED_MS ? "no-screen" : "opening";
  }
  if (input.elapsedMs >= WAIT_GIVE_UP_MS) return "no-answer";
  if (input.elapsedMs >= WAIT_SLOW_MS) return "slow";
  return "opening";
}

export type TerminalWaitAction = "retry" | "cloud" | "sessions";

export type TerminalWaitView = {
  /** Still waiting (spinner) or ended (no spinner). */
  ended: boolean;
  title: string;
  line: string | null;
  /** In the order they are drawn; the first is the main one. */
  actions: TerminalWaitAction[];
};

const WHO: Record<BuilderChannel, string> = {
  local: "The computer with Loki Desktop",
  cloud: "Loki Cloud",
};

/**
 * Pure: the words and buttons for a phase. `cloudOnline` is whether this
 * account's cloud builder is up now; it is offered only to someone waiting on
 * their own computer, since the cloud keeps working when the computer sleeps.
 */
export function terminalWaitView(
  phase: TerminalWaitPhase,
  channel: BuilderChannel,
  cloudOnline: boolean,
  error?: string,
): TerminalWaitView {
  const who = WHO[channel];
  const cloud = channel === "local" && cloudOnline;
  const ways: TerminalWaitAction[] = cloud ? ["cloud", "retry", "sessions"] : ["retry", "sessions"];
  switch (phase) {
    case "opening":
      return { ended: false, title: "Opening the terminal…", line: null, actions: [] };
    case "slow":
      return {
        ended: false,
        title: `Waiting for ${who.toLowerCase()}…`,
        line:
          channel === "local"
            ? "It is taking longer than usual. Your computer may be asleep or busy."
            : "It is taking longer than usual. It may be updating.",
        actions: cloud ? ["cloud", "sessions"] : ["sessions"],
      };
    case "no-answer":
      return {
        ended: true,
        title: `${who} isn't answering`,
        line:
          channel === "local"
            ? cloud
              ? "It may be asleep, offline or busy. The cloud keeps working while it is."
              : "It may be asleep, offline or busy. Wake it, or check Loki is running on it."
            : "It may be updating. Try again in a minute.",
        actions: ways,
      };
    case "no-screen":
      return {
        ended: true,
        title: `${who} opened the terminal but isn't sending it`,
        line:
          channel === "local"
            ? "Restarting Loki on your computer usually fixes this."
            : "Try again in a minute.",
        actions: ways,
      };
    case "error":
      return {
        ended: true,
        title: "The terminal did not open",
        line: error ?? null,
        actions: ways,
      };
  }
}

export const TERMINAL_WAIT_ACTION_LABEL: Record<TerminalWaitAction, string> = {
  retry: "Try again",
  cloud: "Open in the cloud",
  sessions: "Show my sessions",
};
