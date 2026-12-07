/**
 * After Claude's usage limit, work goes to these agents, in this order.
 *
 * DLE-27 (G, 13:15): Claude's limit is shared by every Claude model, so the
 * next step is Codex, then Gemini later — never another Claude model, and
 * never Grok. This list is the one source for that rule: the refusal-time
 * move, and the next unnamed dispatch (routeAroundSpent), both read it.
 * Client-safe: no server imports, so the chooser can name the same order.
 */
export const CLAUDE_FAILOVER_ORDER = ["codex", "gemini"] as const;
export type ClaudeFailoverAgent = (typeof CLAUDE_FAILOVER_ORDER)[number];
/** The first agent in that order: what a just-refused Claude run moves to. */
export const CLAUDE_FAILOVER_AGENT = CLAUDE_FAILOVER_ORDER[0];
