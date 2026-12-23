/**
 * Budget-aware model and effort advice (R86, R89). Unknown never counts as
 * plenty. Numbers come from the reading, never from a guess.
 */
import { tightestWindow, toolQuotaOf, type ToolLimits } from "@/lib/agents/tool-limits";

export type QuotaWindow = {
  tool: string;
  model: string | null;
  remaining: number | null;
  resetsAt: number | null;
  readAt: number;
  source: string;
  /** How long the whole window is. Known, the advice compares the use so far
   *  with the time gone; unknown, it goes by the share left. */
  windowMs?: number | null;
};

export type BudgetAdvice = {
  kind: "none" | "unknown" | "warn";
  line: string;
  suggestModel: string | null;
  suggestEffort: string | null;
};

/** The advice for an open session: what is said, and what one tap changes to. */
export type SessionBudget = {
  line: string;
  model: string | null;
  effort: string | null;
  /** Loki picked the model it is on, and nobody changed it since: only then
   *  may the switching policy change it without a tap. */
  lokiChose?: boolean;
};

const DAY = 24 * 60 * 60_000;

export function budgetAdvice(
  reading: QuotaWindow | null,
  now: number,
  cheaper: { model: string; effort: string } | null,
): BudgetAdvice {
  if (!reading || reading.remaining === null || reading.resetsAt === null) {
    return {
      kind: "unknown",
      line: reading
        ? `${reading.tool} quota is unknown (${reading.source}). Unknown is not plenty.`
        : "Quota has not been read. Unknown is not plenty.",
      suggestModel: null,
      suggestEffort: null,
    };
  }
  const leftMs = reading.resetsAt - now;
  if (leftMs <= 0) {
    return {
      kind: "unknown",
      line: `${reading.tool} reset time has passed and has not been read again.`,
      suggestModel: null,
      suggestEffort: null,
    };
  }
  const daysLeft = leftMs / DAY;
  if (reading.windowMs && reading.windowMs > 0) {
    // At this pace, does it last until the reset? A window barely begun says
    // little about the pace, so half of it must be used before Loki speaks.
    const gone = Math.min(1, Math.max(0, 1 - leftMs / reading.windowMs));
    const used = 1 - reading.remaining;
    if (used < 0.5 || (used <= gone && reading.remaining > 0.02)) {
      return { kind: "none", line: "", suggestModel: null, suggestEffort: null };
    }
  }
  // Comfortable: more than a third left, or more than half the window remains
  // with at least a quarter left.
  else if (reading.remaining >= 0.35 || (reading.remaining >= 0.25 && daysLeft < 2)) {
    return { kind: "none", line: "", suggestModel: null, suggestEffort: null };
  }
  const reset = new Date(reading.resetsAt);
  const when = reset.toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Zurich",
  });
  const share = Math.round(reading.remaining * 100);
  const proposal = cheaper
    ? ` Suggest ${cheaper.model} at ${cheaper.effort}.`
    : " A cheaper model or lower effort would help the quota last.";
  return {
    kind: "warn",
    line: `${reading.tool} has ${share}% of its limit left until ${when}.${proposal}`,
    suggestModel: cheaper?.model ?? null,
    suggestEffort: cheaper?.effort ?? null,
  };
}

/**
 * The advice for one tool as its machine reports it. The cheaper choice stays
 * within the same tool, one step down its own list (strongest first), so it can
 * never be another vendor's.
 */
export function toolBudgetAdvice(
  tool: {
    id: string;
    models?: string[];
    limits?: ToolLimits | null;
    probe?: { detail?: string | null } | null;
  },
  name: string,
  model: string | null,
  now: number,
): BudgetAdvice {
  const quota = toolQuotaOf(tool, now);
  const window = tightestWindow(tool.limits, now);
  const at = model ? (tool.models ?? []).indexOf(model) : -1;
  const next = at >= 0 ? tool.models![at + 1] : undefined;
  return budgetAdvice(
    { ...quota, tool: name, model, windowMs: window?.minutes ? window.minutes * 60_000 : null },
    now,
    next ? { model: next, effort: "medium" } : null,
  );
}
