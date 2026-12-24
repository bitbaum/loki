import { billsByUse } from "@/lib/agents/tool-order";

/**
 * What an opened machine says about one AI tool beyond its state (redesign
 * PRD 7.2): what pays for it, and when it last really answered. Both come
 * from what the machine itself reported: how the tool is signed in there
 * (a subscription sign-in or a key of the person's own; its value never leaves the
 * machine) and the last real call the machine made to it. Nothing here is a
 * default: an unknown reads "not checked yet".
 */
export type ToolFactsInput = {
  installed: boolean;
  auth: "key" | "login" | "none";
  /** The variable or file the sign-in was found in; a plan token is not a key. */
  authVia?: string | null;
  authMode?: string | null;
  probe: { ok: boolean; at: string; detail: string } | null;
} | null;

/** "Subscription", "Your own key", or null when the machine has not said. */
export function toolPaidBy(entry: ToolFactsInput): string | null {
  if (!entry || !entry.installed) return null;
  if (entry.auth === "none") return null;
  return billsByUse(entry) ? "Your own key" : "Subscription";
}

/**
 * "Answered 10 Dec, 07:20", "Did not answer 10 Dec, 07:20", or "Not checked
 * yet". The time is the call's own; `when` words it in the owner's zone.
 */
export function toolChecked(entry: ToolFactsInput, when: (iso: string) => string): string {
  if (!entry || !entry.installed || !entry.probe) return "Not checked yet";
  const at = Date.parse(entry.probe.at);
  if (!Number.isFinite(at)) return "Not checked yet";
  return `${entry.probe.ok ? "Answered" : "Did not answer"} ${when(entry.probe.at)}`;
}

/** The line under a tool's name: "Subscription · Answered 10 Dec, 07:20". */
export function toolFactsLine(entry: ToolFactsInput, when: (iso: string) => string): string {
  const paidBy = toolPaidBy(entry);
  const checked = toolChecked(entry, when);
  // Both unknown: said once.
  if (!paidBy && checked === "Not checked yet") return "Paid by and last answer: not checked yet";
  return `${paidBy ?? "Paid by: not checked yet"} · ${checked}`;
}
