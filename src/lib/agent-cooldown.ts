import { AGENT_FALLBACK_ORDER, looksLikeAgentCapacityIssue } from "@/lib/agent-resolution";

export type RunnerCooldownState = {
  agentId: string;
  /** Epoch ms when the runner is expected to recover. Null if unknown duration. */
  recoversAt: number | null;
  /** Short human-readable reason from the observed limit message. */
  reason: string;
  /** Whether the recovery time was parsed directly or estimated from a 5h window. */
  estimated: boolean;
};

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

const RELATIVE_HM_RE =
  /(?:resets?|try\s+again|available|recover(?:s|y)?|wait)\s+(?:in\s+)?(?:about\s+|~)?(\d+)\s*(?:h|hr|hrs|hour|hours)\s*(?:(?:and\s+)?(\d+)\s*(?:m|min|mins|minute|minutes))?/i;

const RELATIVE_M_RE =
  /(?:resets?|try\s+again|available|recover(?:s|y)?|wait)\s+(?:in\s+)?(?:about\s+|~)?(\d+)\s*(?:m|min|mins|minute|minutes)\b/i;

const FIVE_HOUR_RE = /5[\s-]*h(?:our|r)?\s*(?:limit|window|quota|cap)/i;

/**
 * Extract a cooldown / recovery window from an agent error or session status line.
 * Returns null when the text does not look like a capacity or rate-limit wall.
 */
export function parseAgentCooldown(
  agentId: string,
  text: string,
  nowMs: number = Date.now(),
): RunnerCooldownState | null {
  const trimmed = text.trim();
  if (!trimmed || !looksLikeAgentCapacityIssue(trimmed)) return null;

  const hm = RELATIVE_HM_RE.exec(trimmed);
  if (hm) {
    const hours = Number.parseInt(hm[1]!, 10);
    const mins = hm[2] ? Number.parseInt(hm[2], 10) : 0;
    const deltaMs = hours * HOUR_MS + mins * MINUTE_MS;
    if (deltaMs > 0) {
      return {
        agentId,
        recoversAt: nowMs + deltaMs,
        reason: "Usage limit reached",
        estimated: false,
      };
    }
  }

  const m = RELATIVE_M_RE.exec(trimmed);
  if (m) {
    const mins = Number.parseInt(m[1]!, 10);
    if (mins > 0) {
      return {
        agentId,
        recoversAt: nowMs + mins * MINUTE_MS,
        reason: "Rate limit reached",
        estimated: false,
      };
    }
  }

  if (FIVE_HOUR_RE.test(trimmed)) {
    return {
      agentId,
      recoversAt: nowMs + FIVE_HOURS_MS,
      reason: "5-hour usage window reached",
      estimated: true,
    };
  }

  return {
    agentId,
    recoversAt: null,
    reason: "Usage or token limit reached",
    estimated: true,
  };
}

/** True when a cooldown entry is still active at `nowMs`. */
export function isCoolingDown(
  cooldown: RunnerCooldownState | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!cooldown) return false;
  if (cooldown.recoversAt === null) return true;
  return cooldown.recoversAt > nowMs;
}

/** Human-readable countdown, e.g. "Recovers in ~4h 12m" or "Ready now". */
export function formatRecoveryCountdown(
  cooldown: RunnerCooldownState | null | undefined,
  nowMs: number = Date.now(),
): string | null {
  if (!cooldown) return null;
  if (cooldown.recoversAt === null) return "Waiting for quota reset";
  const remainingMs = cooldown.recoversAt - nowMs;
  if (remainingMs <= 0) return "Ready now";

  const totalMins = Math.ceil(remainingMs / MINUTE_MS);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  const prefix = cooldown.estimated ? "~" : "";

  if (hours > 0 && mins > 0) return `Recovers in ${prefix}${hours}h ${mins}m`;
  if (hours > 0) return `Recovers in ${prefix}${hours}h`;
  return `Recovers in ${prefix}${mins}m`;
}

/**
 * Pick the next installed runner that is NOT currently cooling down.
 * Honours the operator's preferred order, then falls back to AGENT_FALLBACK_ORDER.
 * If every alternative is cooling down, returns the one that recovers soonest.
 */
export function resolveNextReadyAgent(
  currentAgent: string | null | undefined,
  availableIds: readonly string[],
  cooldowns: Readonly<Record<string, RunnerCooldownState | undefined>>,
  order: readonly string[] = AGENT_FALLBACK_ORDER,
  nowMs: number = Date.now(),
): { agentId: string; allCoolingDown: boolean } | null {
  const available = new Set(availableIds);
  const ranked = [...order, ...AGENT_FALLBACK_ORDER.filter((id) => !order.includes(id))];
  const candidates = ranked.filter((id) => available.has(id) && id !== currentAgent);
  if (candidates.length === 0) return null;

  const ready = candidates.find((id) => !isCoolingDown(cooldowns[id], nowMs));
  if (ready) return { agentId: ready, allCoolingDown: false };

  // All alternatives are cooling down — pick the one with the earliest known recovery.
  const sorted = [...candidates].sort((a, b) => {
    const aAt = cooldowns[a]?.recoversAt ?? Number.POSITIVE_INFINITY;
    const bAt = cooldowns[b]?.recoversAt ?? Number.POSITIVE_INFINITY;
    return aAt - bAt;
  });
  return { agentId: sorted[0]!, allCoolingDown: true };
}
