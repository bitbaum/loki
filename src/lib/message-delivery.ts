/**
 * What became of a message typed into a session (R43), told from the session's
 * own screen. The server's 200 only says Loki took it, so that alone is
 * "sent" and never "delivered". Pure.
 */
import {
  DISPATCH_FAILED_LABEL,
  dispatchFailureForPerson,
  type DispatchLiveView,
} from "@/lib/dispatch-status";

export type DeliveryState =
  | "sent"
  | "delivered"
  | "picked-up"
  | "not-delivered"
  /** The screen could not be watched, so nobody can say. */
  | "unconfirmed";

export type ScreenChunk = { at: number; text: string };

export type SentMessage = {
  text: string;
  at: number;
  /** Its screen was moving just before: new output alone proves nothing. */
  busy: boolean;
};

/** Output this soon before the message means the agent was at work. */
export const BUSY_BEFORE_MS = 2_000;
/** An idle screen that says nothing for this long never got the message. */
export const NO_ANSWER_MS = 15_000;
/** Drawing the typed words is over by now; output after it is the agent's. */
export const ECHO_MS = 3_000;

const ANSI = new RegExp(
  `${String.fromCharCode(27)}(?:\\[[0-9;?]*[ -/]*[@-~]|\\][^${String.fromCharCode(7)}]*${String.fromCharCode(7)}|[@-_])`,
  "g",
);
const squash = (s: string) => s.replace(ANSI, "").replace(/\s+/g, "").toLowerCase();

/** The screen shows the message: its first words, or the note a paste leaves. */
function shows(chunks: readonly ScreenChunk[], message: string): boolean {
  const screen = squash(chunks.map((c) => c.text).join(""));
  const words = squash(message).slice(0, 20);
  return (words.length > 0 && screen.includes(words)) || /\[pasted(text|content)/.test(screen);
}

export function deliveryOf(
  sent: SentMessage,
  chunks: readonly ScreenChunk[],
  now: number,
  /** The screen was watched, live, without a gap since before the send. */
  watched: boolean,
): DeliveryState {
  const after = chunks.filter((c) => c.at >= sent.at);
  if (after.length === 0 && !watched) return now - sent.at >= NO_ANSWER_MS ? "unconfirmed" : "sent";
  if (sent.busy) return shows(after, sent.text) ? "delivered" : "sent";
  if (after.some((c) => c.at - sent.at >= ECHO_MS)) return "picked-up";
  if (after.length > 0) return "delivered";
  return now - sent.at >= NO_ANSWER_MS ? "not-delivered" : "sent";
}

export function deliveryWords(state: DeliveryState, busy: boolean, agent: string): string {
  if (state === "picked-up") return `Picked up: ${agent} is working on it.`;
  if (state === "delivered") {
    return busy ? `Delivered. ${agent} reads it when this turn ends.` : "Delivered.";
  }
  if (state === "not-delivered") return "Not delivered: the session's screen did not react.";
  if (state === "unconfirmed")
    return "Not confirmed: Loki could not see the session's screen react.";
  return busy ? `Sent. ${agent} is still working on the last one.` : "Sent.";
}

/**
 * The same states for a note sent from the PRD page (R43, R5.3). No screen is
 * open there, so they come from the machine's own record of the message.
 */
export function noteDelivery(view: DispatchLiveView | null): {
  state: DeliveryState;
  words: string;
} {
  if (!view || view.status === "queued")
    return { state: "sent", words: "Sent. Waiting for the session's machine to take it." };
  if (view.label === DISPATCH_FAILED_LABEL) {
    const why = dispatchFailureForPerson(view.detail) ?? "the session did not take it";
    return { state: "not-delivered", words: `Not delivered: ${why.replace(/\.$/, "")}.` };
  }
  if (view.status === "gone" || view.status === "unconfirmed")
    return {
      state: "unconfirmed",
      words: "Not confirmed: the session has not shown that it read this.",
    };
  if (view.status === "delivered")
    return { state: "delivered", words: "Delivered. The session reads it when this turn ends." };
  if (!view.executed && !view.terminal)
    return { state: "sent", words: "Sent. The machine is typing it into the session." };
  return { state: "picked-up", words: "Picked up: the session is working on it." };
}
