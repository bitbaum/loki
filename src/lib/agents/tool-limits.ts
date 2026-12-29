/**
 * What an AI tool itself says about its limits (R71, R85): each window, the
 * share used and when it starts again. Pure; the files are read on the machine
 * (codex-limits.ts). A window that has started again since the reading says
 * nothing about now, so it is dropped, never shown as full.
 */
import { limitName, quotaFromText, type QuotaRead } from "@/lib/quota-reading";
import { formatReset } from "@/lib/tool-state-label";

export type ToolLimitWindow = {
  /** Share used, 0 to 1. */
  used: number;
  /** Length of the window in minutes (300 = 5 hours, 10080 = a week). */
  minutes: number | null;
  /** When it starts again (ISO). */
  resetsAt: string;
};

export type ToolLimits = {
  windows: ToolLimitWindow[];
  readAt: string;
  source: string;
  /** The plan the tool says it runs on ("plus"). */
  plan?: string;
  /** Paid credits left beside the plan, as the tool writes them. */
  credits?: string;
};

function windowOf(raw: unknown): ToolLimitWindow | null {
  if (!raw || typeof raw !== "object") return null;
  const w = raw as Record<string, unknown>;
  const percent = w.used_percent ?? w.used_percentage;
  const used = typeof percent === "number" ? percent / 100 : NaN;
  const reset = typeof w.resets_at === "number" ? w.resets_at * 1000 : NaN;
  if (!(used >= 0 && used <= 1) || !Number.isFinite(reset) || reset <= 0) return null;
  const minutes = typeof w.window_minutes === "number" && w.window_minutes > 0;
  return {
    used,
    minutes: minutes ? (w.window_minutes as number) : null,
    resetsAt: new Date(reset).toISOString(),
  };
}

/** The newest reading in a piece of a Codex session log, or null. Only the
 *  plan's own limit counts: Codex also logs other meters under other names. */
export function codexLimitsFromLog(text: string): ToolLimits | null {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i]!.includes('"rate_limits"')) continue;
    try {
      const event = JSON.parse(lines[i]!) as {
        timestamp?: unknown;
        payload?: { rate_limits?: Record<string, unknown> | null };
      };
      const limits = event.payload?.rate_limits;
      const at = typeof event.timestamp === "string" ? Date.parse(event.timestamp) : NaN;
      if (!limits || !Number.isFinite(at)) continue;
      if (limits.limit_id !== undefined && limits.limit_id !== "codex") continue;
      const windows = [windowOf(limits.primary), windowOf(limits.secondary)].filter(
        (w): w is ToolLimitWindow => w !== null,
      );
      if (windows.length)
        return {
          windows,
          readAt: new Date(at).toISOString(),
          source: "Codex's own session log",
          ...paidWith(limits.plan_type, creditsOf(limits.credits)),
        };
    } catch {
      // A line cut in half at the start of the piece read.
    }
  }
  return null;
}

/** "0", "12.50" or "unlimited"; undefined when Codex did not say. */
function creditsOf(raw: unknown): string | undefined {
  const c = (raw ?? {}) as { unlimited?: unknown; balance?: unknown };
  if (c.unlimited === true) return "unlimited";
  return typeof c.balance === "string" || typeof c.balance === "number"
    ? String(c.balance)
    : undefined;
}

const WORD = /^[\w .+-]{1,24}$/;
function paidWith(plan: unknown, credits: unknown): Pick<ToolLimits, "plan" | "credits"> {
  return {
    ...(typeof plan === "string" && WORD.test(plan) ? { plan } : {}),
    ...(typeof credits === "string" && WORD.test(credits) ? { credits } : {}),
  };
}

/**
 * What Claude Code tells its status line after every answer (code.claude.com/
 * docs/en/statusline): the 5-hour and the weekly window. The file is written
 * on the machine by the status line Loki starts it with (claude.ts).
 */
export function claudeLimitsFromStatus(text: string, writtenAt: number): ToolLimits | null {
  try {
    const all = (JSON.parse(text) as { rate_limits?: Record<string, unknown> }).rate_limits;
    if (!all) return null;
    const windows = [
      windowOf({ ...(all.five_hour as object), window_minutes: 300 }),
      windowOf({ ...(all.seven_day as object), window_minutes: 10080 }),
    ].filter((w): w is ToolLimitWindow => w !== null);
    return windows.length
      ? { windows, readAt: new Date(writtenAt).toISOString(), source: "Claude Code's status line" }
      : null;
  } catch {
    return null;
  }
}

/** Limits a machine reported, checked before they are stored. */
export function sanitizeToolLimits(raw: unknown): ToolLimits | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const readAt = typeof r.readAt === "string" ? Date.parse(r.readAt) : NaN;
  if (!Array.isArray(r.windows) || !Number.isFinite(readAt)) return null;
  const windows = r.windows.slice(0, 4).flatMap((w): ToolLimitWindow[] => {
    if (!w || typeof w !== "object") return [];
    const { used, minutes, resetsAt } = w as Record<string, unknown>;
    const reset = typeof resetsAt === "string" ? Date.parse(resetsAt) : NaN;
    if (typeof used !== "number" || !(used >= 0 && used <= 1) || !Number.isFinite(reset)) return [];
    return [
      {
        used,
        minutes: typeof minutes === "number" && minutes > 0 ? minutes : null,
        resetsAt: new Date(reset).toISOString(),
      },
    ];
  });
  if (!windows.length) return null;
  return {
    windows,
    readAt: new Date(readAt).toISOString(),
    source: typeof r.source === "string" ? r.source.slice(0, 60) : "the tool",
    ...paidWith(r.plan, r.credits),
  };
}

/** The window that runs out first: the one with the least left. */
export function tightestWindow(
  limits: ToolLimits | null | undefined,
  now: number,
): ToolLimitWindow | null {
  const open = (limits?.windows ?? []).filter((w) => Date.parse(w.resetsAt) > now);
  return open.reduce<ToolLimitWindow | null>((a, b) => (a && a.used >= b.used ? a : b), null);
}

/** What is left of a tool: its own reported limits, else what its last check said. */
export function toolQuotaOf(
  tool: {
    id: string;
    limits?: ToolLimits | null;
    probe?: { detail?: string | null } | null;
    cooldownUntil?: number;
  },
  now: number,
): QuotaRead {
  if (tool.cooldownUntil && tool.cooldownUntil > now) {
    return {
      remaining: 0,
      resetsAt: tool.cooldownUntil,
      out: true,
      source: "CLI refusal",
      readAt: now,
    };
  }
  const window = tightestWindow(tool.limits, now);
  if (!window || !tool.limits) return quotaFromText(tool.probe?.detail, `${tool.id} probe`, now);
  return {
    remaining: 1 - window.used,
    resetsAt: Date.parse(window.resetsAt),
    out: window.used >= 1,
    source: tool.limits.source,
    readAt: Date.parse(tool.limits.readAt),
  };
}

/** Older than this, a reading is shown as old (R71). */
export const LIMITS_FRESH_MS = 15 * 60_000;
/** Tools that write their limits somewhere Loki can read without a prompt. */
const READABLE = new Set(["codex", "claude"]);

/** A subscription's limits, one line each, for Compute (R71). Nothing is made
 *  up: what is not read says why. */
export function limitLines(
  tool: { id: string; label: string; limits?: ToolLimits | null },
  now: number,
  timeZone?: string,
): string[] {
  const { limits } = tool;
  if (!limits) {
    return [
      READABLE.has(tool.id)
        ? `Limits unknown: ${tool.label} says them after its next answer in a session.`
        : `Limits unknown: ${tool.label} does not write them anywhere Loki can read.`,
    ];
  }
  const windows = limits.windows.map((w) => {
    const name = limitName(null, w.minutes);
    const label = name.charAt(0).toUpperCase() + name.slice(1);
    if (Date.parse(w.resetsAt) <= now) return `${label}: started again since the last reading`;
    return `${label}: ${Math.round(w.used * 100)}% used, starts again ${formatReset(w.resetsAt, timeZone)}`;
  });
  const plan = [
    limits.plan ? `Plan: ${limits.plan.charAt(0).toUpperCase()}${limits.plan.slice(1)}` : "",
    limits.credits ? `credits left: ${limits.credits}` : "",
  ].filter(Boolean);
  const old = now - Date.parse(limits.readAt) > LIMITS_FRESH_MS;
  return [
    ...windows,
    ...(plan.length ? [plan.join(" · ")] : []),
    `Read ${formatReset(limits.readAt, timeZone)} from ${limits.source}${old ? ". It may have changed since." : ""}`,
  ];
}
