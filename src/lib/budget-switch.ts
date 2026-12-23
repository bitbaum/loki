/**
 * Which open sessions go to a cheaper model without a tap (R86 point 6): the
 * limit will not last, the person set that model to automatic, and Loki chose
 * the model the session is on. A model somebody picked is theirs. Pure.
 */
import { isPersonTab } from "@/lib/home-terminal";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { maySwitchAutomatically, type SwitchPolicy } from "@/lib/switch-policy";

export type BudgetSwitch = {
  tab: string;
  channel: "cloud" | "local";
  tool: string;
  model: string;
  effort: string | null;
  line: string;
};

export function budgetSwitches(
  sessions: ReadonlyArray<
    Pick<
      SessionIndexRow,
      | "tab"
      | "machine"
      | "provider"
      | "liveness"
      | "state"
      | "waitingReason"
      | "budget"
      | "unsentInput"
    >
  >,
  policy: SwitchPolicy,
): BudgetSwitch[] {
  return sessions.flatMap((s): BudgetSwitch[] => {
    const to = s.budget;
    if (!s.tab || !s.provider || !to?.model || !to.lokiChose || isPersonTab(s.tab)) return [];
    if (s.machine !== "cloud" && s.machine !== "local") return [];
    // Between two turns only, and never over a question it asks.
    if (s.liveness !== "live_pty" || s.state === "working" || s.waitingReason) return [];
    // Words somebody typed and did not send would go out with the command. A
    // runner that does not say so is not asked to guess.
    if (s.unsentInput !== false) return [];
    if (!maySwitchAutomatically(policy, { tool: s.provider, model: to.model })) return [];
    return [
      {
        tab: s.tab,
        channel: s.machine,
        tool: s.provider,
        model: to.model,
        effort: to.effort,
        line: to.line,
      },
    ];
  });
}
