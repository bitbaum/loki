/**
 * Who goes first when more than one start waits for the builder.
 *
 * The queue was strictly oldest-first. On 23 Dec 2026 a production fix for
 * orangecat.ch waited about fifteen minutes behind two incident sessions no
 * person had asked for. Now a hotfix goes first, then what a person started,
 * then what came through a session's message box (which records no sender: a
 * person's or an agent's), then what a machine started. The rank is stored on the queued command
 * (`payload.priority`), so it is the same from every device.
 */
export const DISPATCH_PRIORITY = {
  HOTFIX: "hotfix",
  PERSON: "person",
  SESSION: "session",
  AUTOMATED: "automated",
} as const;

export type DispatchPriority = (typeof DISPATCH_PRIORITY)[keyof typeof DISPATCH_PRIORITY];

export const DISPATCH_PRIORITIES = [
  DISPATCH_PRIORITY.HOTFIX,
  DISPATCH_PRIORITY.PERSON,
  DISPATCH_PRIORITY.SESSION,
  DISPATCH_PRIORITY.AUTOMATED,
] as const;

/** 0 goes first. Anything unknown waits with the automated work. */
export function priorityRank(priority: unknown): number {
  const rank = (DISPATCH_PRIORITIES as readonly unknown[]).indexOf(priority);
  return rank >= 0 ? rank : DISPATCH_PRIORITIES.length - 1;
}

/**
 * The server's own incident dispatches (scripts/hetzner/install-host-alerts.sh)
 * ask for the outcome to be announced, like a person's do, so the request
 * alone cannot tell them apart. Their first words can.
 */
const INCIDENT_PROMPT_RE = /^\s*Automated incident dispatch\b/;

/** The rank a request states, or null to decide it from who sent it. */
export function statedPriority(request: {
  priority?: DispatchPriority;
  prompt?: string | null;
}): DispatchPriority | null {
  if (request.priority) return request.priority;
  return INCIDENT_PROMPT_RE.test(request.prompt ?? "") ? DISPATCH_PRIORITY.AUTOMATED : null;
}
