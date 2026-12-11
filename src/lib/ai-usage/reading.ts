/**
 * How much of an AI tool or model is left, in one shape and one sentence
 * wherever models are listed (redesign PRD 7.9, item R12.2).
 *
 * The rule the whole item rests on: a reading that is missing, stale or
 * cannot be understood is "unknown". Never full, never 100%. A usage endpoint
 * once reported a full tank while the account was locked out
 * (db/schema/provider-quota), and a subscription that ran out was shown as
 * available until a run failed on it (7 Dec).
 *
 * Pure. A reading is whatever a reader produced: rate-limit headers of a call
 * Loki made anyway (provider_quota), a run that hit its limit, later a
 * subscription's own status output. No reader here sends a prompt.
 */

import { AUTO_MODE, readQuota, type PaidBy } from "@/lib/auto-mode/router";

/**
 * What pays: the same four values as a run's `paid_by`, defined once with
 * the auto-mode router (lib/auto-mode/router), which chooses by them.
 */
export type UsageKind = PaidBy;

export type UsageReading = {
  /** "claude", "groq": the AI tool or vendor. */
  tool: string;
  /** As a person reads it: "Claude". */
  toolName: string;
  /** Null when the reading is for all models of the tool together. */
  model: string | null;
  kind: UsageKind;
  /** What the limit is counted over: "week", "5 hours", "day", "minute". Null when not known. */
  window: string | null;
  /** The share that is left, 0 to 1. Null when the source gave an amount only. */
  leftShare: number | null;
  /** The amount left and the limit, in `unit`, when the source gave them. */
  left: number | null;
  limit: number | null;
  unit: "requests" | "tokens" | "usd" | null;
  /** When the window starts again, ISO. Null when not known. */
  resetsAt: string | null;
  /** Which reading this is, in a few words: "the last call's rate-limit headers". */
  source: string;
  /** When it was read, ISO. */
  readAt: string;
};

/**
 * Older than this, a reading is not shown as the present. One number, the
 * router's: what auto mode treats as unknown and what a person is shown as
 * unknown cannot differ.
 */
export const USAGE_STALE_MS = AUTO_MODE.staleReadingMs;
/** A warning goes to the bell at these shares used (proposals). */
export const USAGE_WARN_AT = 0.8;

export type UsageState =
  | { state: "unknown"; why: "not read" | "stale" | "not understood" }
  | { state: "known"; leftShare: number; out: boolean };

const finite = (n: number | null): n is number => typeof n === "number" && Number.isFinite(n);

/** The share left, from the share itself or from amount and limit. Null when neither says. */
function shareOf(r: UsageReading): number | null {
  if (finite(r.leftShare)) return r.leftShare;
  if (finite(r.left) && finite(r.limit) && r.limit > 0) return r.left / r.limit;
  return null;
}

export function usageState(reading: UsageReading | null, now: number): UsageState {
  if (!reading) return { state: "unknown", why: "not read" };
  const readAt = Date.parse(reading.readAt);
  if (!Number.isFinite(readAt)) return { state: "unknown", why: "not understood" };
  // A window that has started again since the reading: what was left then
  // says nothing about now, whatever it said.
  const reset = reading.resetsAt ? Date.parse(reading.resetsAt) : NaN;
  if (Number.isFinite(reset) && reset <= now) return { state: "unknown", why: "stale" };

  // The share, when the reading gives one that can be understood. An amount
  // with no limit is known only when it is nothing: 0 left is out.
  const raw = shareOf(reading);
  const share =
    raw !== null && raw >= 0 && raw <= 1
      ? raw
      : raw === null && finite(reading.left) && reading.left <= 0
        ? 0
        : null;
  // Out, known or unknown is decided in one place: the router's own rule
  // (lib/auto-mode/router readQuota), so this sentence and auto mode's choice
  // rest on the same reading of the same facts.
  const judged = readQuota(
    {
      remaining: share,
      resetsAt: Number.isFinite(reset) ? reset : null,
      out: share !== null && share <= 0,
      source: reading.source,
      readAt,
    },
    now,
  );
  if (judged.state === "out") return { state: "known", leftShare: 0, out: true };
  if (judged.state === "known" && judged.remaining !== null)
    return { state: "known", leftShare: judged.remaining, out: false };
  return {
    state: "unknown",
    why: now - readAt > USAGE_STALE_MS ? "stale" : "not understood",
  };
}

const KIND_WORDS: Record<UsageKind, (toolName: string) => string> = {
  subscription: (toolName) => `your ${toolName} plan`,
  own_key: () => "your own key",
  loki_credit: () => "Loki's AI",
  free_pool: () => "free models",
};

export type UsageClock = {
  /** "12:40" for a time today, in the reader's zone. */
  time: (ms: number) => string;
  /** "Mon 09:00" for a reset. */
  dayTime: (ms: number) => string;
};

/**
 * "Claude · your Claude plan · 64% of the week left · resets Mon 09:00 · read
 * 12:40", or "Claude · your Claude plan · unknown". With no reading at all:
 * "Claude · unknown".
 */
export function usageWords(
  reading: UsageReading | null,
  now: number,
  clock: UsageClock,
  toolName?: string,
): string {
  if (!reading) return `${toolName ?? "AI tool"} · unknown`;
  const who = [
    reading.model ? `${reading.toolName} ${reading.model}` : reading.toolName,
    KIND_WORDS[reading.kind](reading.toolName),
  ];
  const state = usageState(reading, now);
  if (state.state === "unknown") {
    return [...who, state.why === "stale" ? "unknown (last read is too old)" : "unknown"].join(
      " · ",
    );
  }
  const percent = Math.round(state.leftShare * 100);
  const over = reading.window ? ` of the ${reading.window}` : "";
  const parts = [
    ...who,
    state.out
      ? `none left${reading.window ? ` this ${reading.window}` : ""}`
      : `${percent}%${over} left`,
  ];
  if (reading.resetsAt) parts.push(`resets ${clock.dayTime(Date.parse(reading.resetsAt))}`);
  parts.push(`read ${clock.time(Date.parse(reading.readAt))}`);
  return parts.join(" · ");
}

/** On tap: where the figure comes from and when it was read. */
export function usageSource(reading: UsageReading, clock: UsageClock): string {
  return `From ${reading.source}, read ${clock.dayTime(Date.parse(reading.readAt))}.`;
}

/**
 * May a new session start on this tool or model? Only a fresh reading that
 * says nothing is left refuses. Unknown does not: refusing on "unknown" would
 * stop all work whenever a reader is silent.
 */
export function mayStartOn(reading: UsageReading | null, now: number): boolean {
  const state = usageState(reading, now);
  return !(state.state === "known" && state.out);
}

/** "warn" at 80% used, "out" at 100%; null below that or when unknown. */
export function usageWarning(reading: UsageReading | null, now: number): "warn" | "out" | null {
  const state = usageState(reading, now);
  if (state.state !== "known") return null;
  if (state.out) return "out";
  return 1 - state.leftShare >= USAGE_WARN_AT ? "warn" : null;
}

/**
 * A row of `provider_quota` (rate-limit headers of a call Loki made anyway)
 * as a reading. `window_kind` is the vendor's word ("day", "minute").
 */
export function readingFromQuotaRow(
  row: {
    keyOwner: string;
    provider: string;
    model: string;
    scope: string;
    windowKind: string;
    quotaLimit: number | null;
    remaining: number;
    resetAt: Date | null;
    observedAt: Date;
  },
  names: Readonly<Record<string, string>> = {},
): UsageReading {
  return {
    tool: row.provider,
    toolName: names[row.provider] ?? row.provider,
    model: row.model || null,
    kind: row.keyOwner === "platform" ? "loki_credit" : "own_key",
    window: row.windowKind || null,
    leftShare: null,
    left: row.remaining,
    limit: row.quotaLimit,
    unit: row.scope === "tokens" ? "tokens" : "requests",
    resetsAt: row.resetAt ? row.resetAt.toISOString() : null,
    source: "the rate-limit headers of the last call",
    readAt: row.observedAt.toISOString(),
  };
}
