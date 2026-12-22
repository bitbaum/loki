/**
 * Budget-aware model and effort advice (R86, R89). Unknown never counts as
 * plenty. Numbers come from the reading, never from a guess.
 */
export type QuotaWindow = {
  tool: string;
  model: string | null;
  remaining: number | null;
  resetsAt: number | null;
  readAt: number;
  source: string;
};

export type BudgetAdvice = {
  kind: "none" | "unknown" | "warn";
  line: string;
  suggestModel: string | null;
  suggestEffort: string | null;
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
  // Comfortable: more than a third left, or more than half the window remains
  // with at least a quarter left.
  if (reading.remaining >= 0.35 || (reading.remaining >= 0.25 && daysLeft < 2)) {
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
