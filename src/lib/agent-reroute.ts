import { providerLabel } from "@/config/quota-alternatives";
import type { RerouteWhy } from "@/lib/provider-switch";

/** A dispatch that went to another agent than the project's (lib/dispatch-agent-route). */
export type AgentReroute = {
  from: string;
  to: string;
  because: string;
  why: RerouteWhy;
  /** Why that one: "62% of its limit left". */
  room?: string;
};

/** One sentence for the thread: which agent took the task, and why. */
export function agentRerouteSentence(r: AgentReroute): string {
  const from = providerLabel(r.from);
  const to = `${providerLabel(r.to)}${r.room ? ` (${r.room})` : ""}`;
  if (r.why !== "spent" && r.why !== "not-installed")
    return `${r.because.replace(/\.?$/, "")}, so ${to} took this one, as your switching policy allows. The project's agent is unchanged.`;
  return r.why === "not-installed"
    ? `${from} cannot start on this builder, so ${to} took this one. The project's agent is unchanged.`
    : `${from} has run out of usage, so ${to} took this one. The project's agent is unchanged; top up ${from} or switch the project to keep it off.`;
}

/** The chosen tool cannot start and nobody said another may take its work. */
export type ToolHold = {
  meant: string;
  because: string;
  resetsAt: string | null;
  /** The tool offered instead; null when no other can take it now. */
  offer: string | null;
};

/** What a held job is waiting for, and what its two buttons do. */
export function holdSentence(hold: ToolHold): string {
  const meant = providerLabel(hold.meant);
  return hold.offer
    ? `${hold.because} Nothing was started. It waits and starts on ${meant} when that is back. "Do it" runs it on ${providerLabel(hold.offer)} now, "Not now" cancels it.`
    : `${hold.because} Nothing was started. It waits and starts on ${meant} when that is back. "Do it" tries ${meant} now, "Not now" cancels it.`;
}
