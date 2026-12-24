/**
 * When Loki speaks up about an AI tool's limit without being asked (R92, R86):
 * once when it runs out, once when a tenth is left, once when only the part
 * kept for saving work is left (R905), and once when, at the pace so far, a
 * limit of a day or longer will not last until it starts again. Pure;
 * alerts/tool-limits writes them.
 */
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { allowanceOf } from "@/lib/agents/low-allowance";
import { LIMITS_FRESH_MS, tightestWindow, toolQuotaOf } from "@/lib/agents/tool-limits";
import { toolBudgetAdvice } from "@/lib/budget-advice";
import { limitName } from "@/lib/quota-reading";
import { formatReset } from "@/lib/tool-state-label";

export type ToolLimitNotice = {
  tool: string;
  kind: Kind;
  /** The same limit until the same reset is one event, on every machine. */
  episode: string;
  title: string;
  line: string;
  /** Shown, not sent to a phone: a limit of a few hours. */
  quiet?: boolean;
};

/** Later ones say more: once one was said, an earlier one for the same limit is old news. */
const KINDS = ["short", "low", "kept", "out"] as const;
type Kind = (typeof KINDS)[number];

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
    if (!window?.minutes) return [];
    const long = window.minutes >= SHORT_FROM_MINUTES;
    // Only a share read just now: an old one is not what is left.
    const fresh = quota.readAt !== null && now - quota.readAt <= LIMITS_FRESH_MS;
    const stage = fresh && !answered ? allowanceOf(1 - window.used) : "fine";
    if (stage !== "fine") {
      const share = `${Math.round((1 - window.used) * 100)}%`;
      const back = formatReset(reset, input.timeZone);
      const again = back ? ` It starts again ${back}.` : "";
      return [
        {
          tool: entry.id,
          kind: stage,
          episode: `${entry.id}:${stage}:${until}`,
          title:
            stage === "kept"
              ? `${name} is nearly out: ${share} of its ${limitName(null, window.minutes)} is left`
              : `${name} has ${share} of its ${limitName(null, window.minutes)} left`,
          line:
            stage === "kept"
              ? `Loki starts nothing new on it by itself, so open sessions can finish and save.${again}`
              : `Now is a good time to save what is open, or to carry a session on with another AI tool.${again}`,
          ...(long ? {} : { quiet: true }),
        },
      ];
    }
    if (!long) return [];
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
  const wasSaid = (n: ToolLimitNotice) =>
    KINDS.slice(KINDS.indexOf(n.kind)).some((kind) =>
      said.has(n.episode.replace(`:${n.kind}:`, `:${kind}:`)),
    );
  return {
    raise: input.notices.filter((n) => !wasSaid(n)),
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
