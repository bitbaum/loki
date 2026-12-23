/**
 * When Loki speaks up about an AI tool's limit without being asked (R92, R86):
 * once when it runs out, and once when, at the pace so far, a limit of a day
 * or longer will not last until it starts again. Pure; alerts/tool-limits
 * writes them.
 */
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { tightestWindow, toolQuotaOf } from "@/lib/agents/tool-limits";
import { toolBudgetAdvice } from "@/lib/budget-advice";
import { formatReset } from "@/lib/tool-state-label";

export type ToolLimitNotice = {
  tool: string;
  kind: "out" | "short";
  /** The same limit until the same reset is one event, on every machine. */
  episode: string;
  title: string;
  line: string;
};

const HOUR = 60 * 60_000;
/** Running short of a five-hour limit is an ordinary afternoon, not news. */
const SHORT_FROM_MINUTES = 24 * 60;

export function toolLimitNotices(input: {
  inventory: readonly ProviderInventoryEntry[];
  turnedOn: readonly string[];
  nameOf: (tool: string) => string;
  now: number;
  timeZone?: string;
}): ToolLimitNotice[] {
  const { now } = input;
  return input.inventory.flatMap((entry): ToolLimitNotice[] => {
    if (!entry.installed || !input.turnedOn.includes(entry.id)) return [];
    const name = input.nameOf(entry.id);
    const quota = toolQuotaOf(entry, now);
    // It answered after that reading (extra credits, say): it is not out.
    const answered =
      entry.probe?.ok === true && Date.parse(entry.probe.at) > (quota.readAt ?? Infinity);
    const reset = quota.resetsAt && quota.resetsAt > now ? quota.resetsAt : null;
    // To the hour: a tool words the same reset a few seconds apart.
    const until = reset ? Math.round(reset / HOUR) : "unknown";
    if (quota.out) {
      if (answered) return [];
      const when = formatReset(reset, input.timeZone);
      return [
        {
          tool: entry.id,
          kind: "out",
          episode: `${entry.id}:out:${until}`,
          title: `${name} has run out of its limit`,
          line: `${when ? `It is back ${when}.` : "When it is back is not reported."} Work for it waits until then, or you pick another AI tool.`,
        },
      ];
    }
    const window = tightestWindow(entry.limits, now);
    if (!window?.minutes || window.minutes < SHORT_FROM_MINUTES) return [];
    const advice = toolBudgetAdvice(entry, name, entry.modelDefault ?? null, now);
    if (advice.kind !== "warn") return [];
    return [
      {
        tool: entry.id,
        kind: "short",
        episode: `${entry.id}:short:${until}`,
        title: `${name} will not last until its limit starts again`,
        line: advice.line,
      },
    ];
  });
}

/** What to raise and what to take down, given what was raised before. A notice
 *  the person closed is not raised a second time for the same limit. */
export function planToolLimitAlerts(input: {
  notices: readonly ToolLimitNotice[];
  machine: string;
  before: ReadonlyArray<{ id: string; dismissed: boolean | null; metadata: unknown }>;
}): { raise: ToolLimitNotice[]; close: string[] } {
  const meta = (m: unknown) => (m ?? {}) as { episode?: unknown; machine?: unknown };
  const current = new Set(input.notices.map((n) => n.episode));
  const said = new Set(input.before.map((b) => meta(b.metadata).episode));
  return {
    raise: input.notices.filter((n) => !said.has(n.episode)),
    // Only this machine's own: another one's reading may be newer or older.
    close: input.before
      .filter(
        (b) =>
          !b.dismissed &&
          meta(b.metadata).machine === input.machine &&
          !current.has(String(meta(b.metadata).episode)),
      )
      .map((b) => b.id),
  };
}
