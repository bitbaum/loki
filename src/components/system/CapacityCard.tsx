import { Gauge } from "lucide-react";
import { SystemBlock, SystemBlockHeader } from "./SystemBlock";
import { EmptyState } from "@/components/ui/empty-state";
import { buildsByAccountThisMonth, queueWaitByChannel } from "@/db/queries/build-allowance";
import { CHF_PER_USD, LOKI_KEY_MONTHLY_CAP_CHF } from "@/config/welcome-changes";
import { lokiKeySpentUsdThisMonth } from "@/db/queries/loki-key-spend";

/**
 * The numbers that decide when the next wall is hit, read instead of guessed
 * (ROADMAP "Capacity you can read"): how long work waited for a builder in
 * the last day, per channel; this month's builds, tokens and cost per
 * account; and what Loki's key has spent or reserved against its one monthly cap.
 * Founder-only.
 */
function seconds(n: number | null): string {
  if (n == null) return "—";
  if (n < 90) return `${Math.round(n)} s`;
  return `${Math.round(n / 60)} min`;
}
/** A wait longer than this is worth a look; shorter ones are the queue doing its job. */
const SLOW_WAIT_S = 30 * 60;

/** Where work ran, in words: the queue's channel ids are "cloud", "local", or none. */
function channelName(channel: string | null): string {
  if (channel === "cloud") return "On Loki's servers";
  if (channel === "local") return "On your computer";
  return channel ? channel : "On any computer";
}

const chf = (usd: number) => `CHF ${(usd * CHF_PER_USD).toFixed(2)}`;
const k = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : `${Math.round(n)}`;

export async function CapacityCard() {
  const [waits, builds, welcomeUsd] = await Promise.all([
    queueWaitByChannel().catch(() => null),
    buildsByAccountThisMonth().catch(() => null),
    lokiKeySpentUsdThisMonth().catch(() => null),
  ]);
  if (!waits || !builds || welcomeUsd == null) return null;

  return (
    <SystemBlock>
      <SystemBlockHeader icon={Gauge} title="Builds and cost" />
      <div className="space-y-4">
        <p className="text-sm text-text-secondary">
          Loki&apos;s key this month (plan builds and yours, reserved runs included; welcome builds
          cost nothing): {chf(welcomeUsd)} of CHF {LOKI_KEY_MONTHLY_CAP_CHF}.
        </p>
        <div>
          <p className="ui-micro-label mb-1">How long work waited to start, last 24 h</p>
          {waits.length === 0 ? (
            <EmptyState>No work started in the last day.</EmptyState>
          ) : (
            <ul className="divide-y divide-border-subtle text-sm">
              {waits.map((w) => (
                <li
                  key={w.channel ?? "any"}
                  className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5"
                >
                  <span className="font-medium text-text-primary">{channelName(w.channel)}</span>
                  <span className="text-text-secondary">{w.claimed} started</span>
                  <span className="ml-auto text-xs text-text-tertiary">
                    usually {seconds(w.medianSeconds)} ·{" "}
                    <span
                      className={
                        (w.worstSeconds ?? 0) > SLOW_WAIT_S ? "text-status-warning" : undefined
                      }
                    >
                      longest {seconds(w.worstSeconds)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <p className="ui-micro-label mb-1">Builds this month, per account</p>
          {builds.length === 0 ? (
            <EmptyState>No run opened this month yet.</EmptyState>
          ) : (
            <ul className="divide-y divide-border-subtle text-sm">
              {builds.map((b) => (
                <li key={b.userId} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
                  <span className="font-medium text-text-primary">
                    {b.label ?? b.userId.slice(0, 8)}
                  </span>
                  <span className="text-text-secondary">
                    {b.runs} runs{b.onLoki ? ` · ${b.onLoki} on Loki's AI` : ""}
                  </span>
                  <span className="ml-auto text-xs text-text-tertiary">
                    {k(b.tokens)} tokens · {chf(b.costUsd)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </SystemBlock>
  );
}
