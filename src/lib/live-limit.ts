/**
 * A usage limit seen on a live terminal, and whether the policy allows a
 * same-tab switch. Pure: the runner records the cooldown and only relaunches
 * when this says so. Unset autopilot is not a yes.
 */
import {
  decideHeadlessReroute,
  MAX_AUTO_REROUTES_PER_WINDOW,
  type HeadlessRerouteDecision,
} from "@/lib/auto-reroute";
import { limitKind, parseAgentCooldown, type RunnerCooldownState } from "@/lib/agent-cooldown";
import { FAILOVER_ORDER } from "@/lib/agents/provider-auth";
import { resolveNextReadyAgent } from "@/lib/provider-switch";

/** Usage limit on this screen, or null for context exhaustion, a down runner, or ordinary output. */
export function observeTerminalLimit(
  text: string,
  agentId: string,
  nowMs: number = Date.now(),
): RunnerCooldownState | null {
  if (limitKind(text) !== "usage") return null;
  return parseAgentCooldown(agentId, text, nowMs);
}

export type LiveSwitchPlanInput = {
  text: string;
  agentId: string;
  nowMs?: number;
  /** Installed engines this machine can launch. Defaults to Claude, Codex, then Gemini. */
  availableIds?: readonly string[];
  cooldowns?: Readonly<Record<string, RunnerCooldownState | undefined>>;
  /** The project's autopilot is on. False when it was not read. */
  automationOn: boolean;
  hasDir: boolean;
  hasPendingSwitch?: boolean;
  recentSwitchCount?: number;
  order?: readonly string[];
};

/**
 * Whether to leave this engine for the next one that can answer.
 * Context exhaustion does not switch. When every alternative is also
 * cooling down, there is no switch — relaunching the soonest one would loop.
 */
export function planLimitSwitch(input: LiveSwitchPlanInput): HeadlessRerouteDecision {
  const nowMs = input.nowMs ?? Date.now();
  const seen = observeTerminalLimit(input.text, input.agentId, nowMs);
  const cooldowns: Record<string, RunnerCooldownState | undefined> = { ...input.cooldowns };
  if (seen) cooldowns[input.agentId] = seen;
  const next = seen
    ? resolveNextReadyAgent(
        input.agentId,
        input.availableIds ?? FAILOVER_ORDER,
        cooldowns,
        input.order ?? FAILOVER_ORDER,
        nowMs,
      )
    : null;
  return decideHeadlessReroute({
    capacityIssue: Boolean(seen),
    automationOn: input.automationOn,
    nextAgent: next && !next.allCoolingDown ? next.agentId : null,
    hasDir: input.hasDir,
    hasPendingSwitch: input.hasPendingSwitch ?? false,
    recentSwitchCount: input.recentSwitchCount ?? 0,
    maxSwitchesPerWindow: MAX_AUTO_REROUTES_PER_WINDOW,
  });
}
