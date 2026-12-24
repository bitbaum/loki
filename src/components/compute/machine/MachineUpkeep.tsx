"use client";

import type { MachinesResponse, MachineCard } from "@/app/api/machines/route";
import { LimitsPanel } from "@/components/machines/LimitsPanel";
import { LiveProducts } from "@/components/machines/LiveProducts";
import { Fold } from "@/components/ui/fold";
import { MACHINES_COPY } from "@/config/machines";
import { useFetch } from "@/hooks/use-fetch";
import { describeCron } from "@/lib/cron-words";
import type { CronJob } from "@/lib/crons-shared";
import { FactList } from "./MachineFacts";

const C = MACHINES_COPY.profile;
const gb = (mb: number) => `${Math.round((mb / 1024) * 10) / 10} GB`;

/** What only somebody looking after the machine opens: limits, programs, jobs. */
export function MachineUpkeep({
  machine,
  view,
}: {
  machine: MachineCard;
  view: Pick<MachinesResponse, "productSwap" | "productLimits">;
}) {
  const cloud = machine.id === "cloud";
  const { data: cron } = useFetch<{ jobs?: CronJob[] }>(cloud ? "/api/crons" : null);
  const jobs = cron?.jobs ?? [];
  const limits = machine.runnerLimits;
  const software = machine.software;
  const facts = [
    {
      label: "Sessions",
      value: limits && `${limits.workingMax} working at once, ${gb(limits.boxMemoryMb)} for each`,
    },
    {
      label: "Kept free",
      value: limits && `${gb(limits.minAvailableMb)} of memory before one starts`,
    },
    {
      label: MACHINES_COPY.facts.software,
      value: software && [software.installed, software.missing].filter(Boolean).join(" · "),
    },
    { label: MACHINES_COPY.facts.containers, value: machine.containers },
  ].flatMap((f) => (f.value ? [{ label: f.label, value: f.value }] : []));
  const hasProducts = cloud && view.productLimits.length > 0;
  if (facts.length === 0 && jobs.length === 0 && !hasProducts) return null;
  return (
    <Fold title={C.advanced}>
      <div className="flex flex-col gap-6">
        <FactList facts={facts} />
        {limits && !machine.sessionsUnread && <LimitsPanel machineId={machine.id} now={limits} />}
        {hasProducts && (
          <LiveProducts
            swap={view.productSwap ?? []}
            limits={view.productLimits}
            readAt={machine.lastSeen}
          />
        )}
        {jobs.length > 0 && (
          <section>
            <h3 className="ui-machine-engines-title">{C.scheduled}</h3>
            <FactList
              facts={jobs.map((job) => ({
                label: job.name,
                value: !job.enabled
                  ? "Paused"
                  : job.schedule?.expr
                    ? (describeCron(job.schedule.expr) ?? "At its own times")
                    : "No time set",
              }))}
            />
          </section>
        )}
      </div>
    </Fold>
  );
}
