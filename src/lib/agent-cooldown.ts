import { looksLikeAgentCapacityIssue } from "@/lib/agent-resolution";

export type LimitKind = "usage" | "context" | "runner";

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
const DAY_MS = 24 * HOUR_MS;

/** Usage language, without the context-window phrases the capacity regex also matches. */
const USAGE_RE =
  /rate\s*limit|quota|credit|usage\s*limit|token\s*limit|weekly\s*limit|limit\s+left:\s*0%|hit your .{0,40}limit|out\s+of\s+(?:extra\s+)?(?:tokens|usage)|insufficient\s+quota|5[\s-]*h(?:our|r)?\s*(?:limit|window)/i;

const CONTEXT_RE = /context\s*(?:window|length|limit)|maximum\s+context/i;

const RUNNER_RE =
  /runner (?:is )?(?:unavailable|offline|not connected)|builder (?:is )?(?:offline|unavailable)|no runner (?:is )?connected/i;

const RELATIVE_HM_RE =
  /(?:resets?|try\s+again|available|recover(?:s|y)?|wait)\s+(?:in\s+)?(?:about\s+|~)?(\d+)\s*(?:h|hr|hrs|hour|hours)\s*(?:(?:and\s+)?(\d+)\s*(?:m|min|mins|minute|minutes))?/i;

const RELATIVE_M_RE =
  /(?:resets?|try\s+again|available|recover(?:s|y)?|wait)\s+(?:in\s+)?(?:about\s+|~)?(\d+)\s*(?:m|min|mins|minute|minutes)\b/i;

const FIVE_HOUR_RE = /5[\s-]*h(?:our|r)?\s*(?:limit|window|quota|cap)/i;

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
] as const;

/** A busy spawn (ETXTBSY / EBUSY) is not a missing CLI and not a failed probe. */
export function isSpawnBusyDetail(text: string | null | undefined): boolean {
  return /ETXTBSY|EBUSY|text file busy/i.test(text ?? "");
}

/**
 * Usage limit, context exhaustion, or the machine being down.
 * Context and runner language are not an engine cooldown: the same engine
 * can start fresh, or the machine is the problem.
 */
export function limitKind(text: string | null | undefined): LimitKind | null {
  const trimmed = text?.trim() ?? "";
  if (!trimmed || isSpawnBusyDetail(trimmed)) return null;
  if (RUNNER_RE.test(trimmed) && !USAGE_RE.test(trimmed)) return "runner";
  if (
    USAGE_RE.test(trimmed) ||
    (looksLikeAgentCapacityIssue(trimmed) && !CONTEXT_RE.test(trimmed))
  ) {
    return "usage";
  }
  if (CONTEXT_RE.test(trimmed)) return "context";
  return null;
}

function parseClock(text: string): { h: number; m: number } | null {
  const ampm = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(text);
  if (ampm) {
    let h = Number.parseInt(ampm[1]!, 10);
    const m = ampm[2] ? Number.parseInt(ampm[2], 10) : 0;
    if (h < 1 || h > 12 || m > 59) return null;
    const ap = ampm[3]!.toLowerCase();
    if (h === 12) h = 0;
    if (ap === "pm") h += 12;
    return { h, m };
  }
  const hm = /\b(\d{1,2}):(\d{2})\b/.exec(text);
  if (!hm) return null;
  const h = Number.parseInt(hm[1]!, 10);
  const m = Number.parseInt(hm[2]!, 10);
  if (h > 23 || m > 59) return null;
  return { h, m };
}

/**
 * A clock or calendar reset, interpreted in UTC so the same phrase parses
 * the same way on the laptop and in CI. A time already past rolls forward:
 * a dated day to next year, a weekday by a week, a bare clock by a day.
 */
function parseResetAt(text: string, nowMs: number): number | null {
  const clock = parseClock(text);
  const wd = /\b(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday)?\b/i.exec(text);
  const dayMonth = /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.exec(
    text,
  );
  const monthDay = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})\b/i.exec(
    text,
  );
  const now = new Date(nowMs);
  const h = clock?.h ?? 0;
  const m = clock?.m ?? 0;

  let month: number | null = null;
  let day: number | null = null;
  if (dayMonth) {
    day = Number.parseInt(dayMonth[1]!, 10);
    month = MONTHS.indexOf(dayMonth[2]!.slice(0, 3).toLowerCase() as (typeof MONTHS)[number]);
  } else if (monthDay) {
    month = MONTHS.indexOf(monthDay[1]!.slice(0, 3).toLowerCase() as (typeof MONTHS)[number]);
    day = Number.parseInt(monthDay[2]!, 10);
  }
  if (month !== null && month >= 0 && day !== null && day >= 1 && day <= 31) {
    let t = Date.UTC(now.getUTCFullYear(), month, day, h, m, 0, 0);
    if (t <= nowMs) t = Date.UTC(now.getUTCFullYear() + 1, month, day, h, m, 0, 0);
    return t;
  }

  if (wd) {
    const target = WEEKDAYS.indexOf(wd[1]!.slice(0, 3).toLowerCase() as (typeof WEEKDAYS)[number]);
    if (target < 0) return null;
    let add = (target - now.getUTCDay() + 7) % 7;
    let t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add, h, m, 0, 0);
    if (t <= nowMs) {
      add += 7;
      t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add, h, m, 0, 0);
    }
    return t;
  }

  if (clock && /\b(?:resets?|reset at|available at|until)\b/i.test(text)) {
    let t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, m, 0, 0);
    if (t <= nowMs) t += DAY_MS;
    return t;
  }
  return null;
}

/**
 * Extract a cooldown / recovery window from an agent error or session status line.
 * Returns null unless the text is a usage limit (context exhaustion and a
 * missing runner are different problems).
 */
export function parseAgentCooldown(
  agentId: string,
  text: string,
  nowMs: number = Date.now(),
): RunnerCooldownState | null {
  const trimmed = text.trim();
  if (limitKind(trimmed) !== "usage") return null;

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

  const minutes = RELATIVE_M_RE.exec(trimmed);
  if (minutes) {
    const mins = Number.parseInt(minutes[1]!, 10);
    if (mins > 0) {
      return {
        agentId,
        recoversAt: nowMs + mins * MINUTE_MS,
        reason: "Rate limit reached",
        estimated: false,
      };
    }
  }

  const at = parseResetAt(trimmed, nowMs);
  if (at !== null) {
    return {
      agentId,
      recoversAt: at,
      reason: "Usage limit reached",
      estimated: false,
    };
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
