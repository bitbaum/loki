import { providerChoiceFor, type ProviderChoiceProject } from "@/lib/provider-choice";
import { nextProvider, routeAroundSpent } from "@/lib/provider-switch";
import { readSwitchPolicy } from "@/lib/machines/switch-policy-store";
import { UNREAD_SWITCH_POLICY, maySwitchAutomatically } from "@/lib/switch-policy";
import type { AgentReroute, ToolHold } from "@/lib/agent-reroute";

export { agentRerouteSentence, type AgentReroute, type ToolHold } from "@/lib/agent-reroute";

/**
 * The agent a dispatch nobody pinned should start: the project's own, unless
 * Loki has just watched it refuse for capacity and another agent can answer.
 *
 * Kickoff, Feedback's Implement and the retry already asked this; a task typed
 * in Loki's chat did not. On 2026-11-12 the orangecat project's agent was
 * Grok, whose Grok Build balance was used up ("402 Payment Required: Grok Build
 * usage balance exhausted"), and every chat message to it failed in fifteen
 * seconds while Claude Code, on the same builder, answered.
 *
 * It switches by itself only to a tool the person set to automatic (R70, R89),
 * and never to one that charges for each use.
 * Any other is offered: the work is held until they choose, or until the tool
 * they chose is back (lib/runs/tool-choice).
 *
 * Not a preference change: the next dispatch after the balance is topped up
 * goes back to the project's agent. Anything unreadable keeps the preferred
 * agent; a possible run beats a certain none.
 */
export async function agentAvoidingSpent(
  userId: string,
  project: ProviderChoiceProject,
  preferred: string,
): Promise<{ agent: string; rerouted: AgentReroute | null; hold: ToolHold | null }> {
  const stay = { agent: preferred, rerouted: null, hold: null };
  const [choice, policy] = await Promise.all([
    providerChoiceFor(userId, project, { current: preferred }).catch(() => null),
    readSwitchPolicy(userId).catch(() => UNREAD_SWITCH_POLICY),
  ]);
  if (!choice) return stay;
  const because = choice.wall?.because ?? choice.currentMissing ?? choice.spent[preferred];
  if (!because) return stay;
  const allowed = choice.options.filter((o) =>
    maySwitchAutomatically(policy, { tool: o.id, billed: o.billed }),
  );
  const decided = routeAroundSpent({
    preferred,
    spent: choice.spent,
    options: allowed,
    notInstalled: choice.currentMissing,
    wall: choice.wall,
  });
  if (!decided.rerouted) {
    return {
      ...stay,
      hold: {
        meant: preferred,
        because,
        resetsAt: choice.wall?.resetsAt ?? null,
        offer: nextProvider(choice.options)?.id ?? null,
      },
    };
  }
  const room = allowed.find((o) => o.id === decided.agent)?.room;
  return {
    agent: decided.agent,
    rerouted: {
      from: preferred,
      to: decided.agent,
      because: decided.rerouted.because,
      why: decided.rerouted.why,
      ...(room ? { room } : {}),
    },
    hold: null,
  };
}
