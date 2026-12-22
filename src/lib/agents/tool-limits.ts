/**
 * What an AI tool itself says about its limits (R71, R85): each window, the
 * share used and when it starts again. Pure; the files are read on the machine
 * (codex-limits.ts). A window that has started again since the reading says
 * nothing about now, so it is dropped, never shown as full.
 */
import { quotaFromText, type QuotaRead } from "@/lib/quota-reading";

export type ToolLimitWindow = {
  /** Share used, 0 to 1. */
  used: number;
  /** Length of the window in minutes (300 = 5 hours, 10080 = a week). */
  minutes: number | null;
  /** When it starts again (ISO). */
  resetsAt: string;
};

export type ToolLimits = { windows: ToolLimitWindow[]; readAt: string; source: string };

function windowOf(raw: unknown): ToolLimitWindow | null {
  if (!raw || typeof raw !== "object") return null;
  const w = raw as Record<string, unknown>;
  const used = typeof w.used_percent === "number" ? w.used_percent / 100 : NaN;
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
        return { windows, readAt: new Date(at).toISOString(), source: "Codex's own session log" };
    } catch {
      // A line cut in half at the start of the piece read.
    }
  }
  return null;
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
  tool: { id: string; limits?: ToolLimits | null; probe?: { detail?: string | null } | null },
  now: number,
): QuotaRead {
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
