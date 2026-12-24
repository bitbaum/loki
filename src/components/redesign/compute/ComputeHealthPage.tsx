"use client";

import { PageLayout } from "@/components/ui/page-layout";
import { LiveProducts } from "@/components/machines/LiveProducts";
import { WhereFrom } from "@/components/ui/where-from";
import { usePoll } from "@/hooks/use-poll";
import type { MachineCard, MachinesResponse } from "@/app/api/machines/route";
import { EmptyState } from "@/components/ui/empty-state";

/** Machine health in plain words, the same readings as Compute. */
export function ComputeHealthPage() {
  const { data, loading, refetch } = usePoll<MachinesResponse>("/api/machines", 15_000);
  if (loading && !data) {
    return (
      <PageLayout title="Health" subtitle="Loading…">
        <p className="text-sm text-text-secondary">Reading the machines…</p>
      </PageLayout>
    );
  }
  if (!data) {
    return (
      <PageLayout title="Health">
        <EmptyState
          title="Health could not be read"
          action={
            <button type="button" className="ui-btn-primary min-h-11" onClick={refetch}>
              Try again
            </button>
          }
        >
          Nothing was stopped or changed.
        </EmptyState>
      </PageLayout>
    );
  }
  const machines = [data.computer, data.loki].filter((m): m is MachineCard => Boolean(m));
  return (
    <PageLayout title="Health" subtitle="Disk, memory and swap, in plain words.">
      <div className="ui-compute">
        <div className="ui-compute-main flex flex-col gap-4">
          {machines.map((m) => (
            <section key={m.id} className="ui-mrow p-4">
              <h2 className="font-medium text-text-primary">
                {m.name}{" "}
                <span className="text-sm font-normal text-text-secondary">
                  {m.online ? "On" : "Off"}
                </span>
              </h2>
              <HealthLine
                label="Disk"
                text={m.disk}
                used={m.diskUsed}
                readAt={m.lastSeen}
                of="machine-disk"
              />
              <HealthLine
                label="Memory"
                text={m.memory}
                used={m.memoryUsed}
                readAt={m.lastSeen}
                of="machine-memory"
              />
              <HealthLine
                label="Swap"
                text={m.swapMeter ?? m.swap}
                used={m.swapUsed ?? null}
                readAt={m.lastSeen}
                of="machine-memory"
              />
              <p className="mt-2 text-sm text-text-secondary">
                {m.sessionRows.length
                  ? `${m.sessionRows.length} ${m.sessionRows.length === 1 ? "session" : "sessions"} open`
                  : "No AI tool sessions running"}
              </p>
            </section>
          ))}
          <LiveProducts
            swap={data.productSwap ?? []}
            limits={data.productLimits}
            readAt={data.loki?.lastSeen ?? null}
          />
        </div>
      </div>
    </PageLayout>
  );
}

function HealthLine({
  label,
  text,
  used,
  readAt,
  of,
}: {
  label: string;
  text: string | null;
  used: number | null;
  readAt: string | null;
  of: "machine-disk" | "machine-memory";
}) {
  const warn = (used ?? 0) >= 0.8;
  return (
    <p className="mt-2 text-sm">
      <span className={warn ? "font-medium text-status-warning" : "text-text-primary"}>
        {label} <WhereFrom of={of} readAt={readAt} />
      </span>
      <span className="block text-text-secondary">{text ?? "Not reported"}</span>
    </p>
  );
}
