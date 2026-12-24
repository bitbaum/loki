"use client";

import { useState, type ComponentProps } from "react";
import Link from "next/link";
import type { MachineCard } from "@/app/api/machines/route";
import { CleanupPanel } from "@/components/machines/CleanupPanel";
import { LimitsPanel } from "@/components/machines/LimitsPanel";
import { LiveProducts } from "@/components/machines/LiveProducts";
import { WhereFrom } from "@/components/ui/where-from";
import { postJson } from "@/lib/api/fetch";
import { cn } from "@/lib/utils";

type Tab = "tools" | "health" | "scheduled";

export function ComputeOpen({
  machine,
  jobs,
  products,
  onClose,
  onChange,
}: {
  machine: MachineCard;
  /** What each live product on this server holds, and the most it may use. */
  products?: Pick<ComponentProps<typeof LiveProducts>, "swap" | "limits">;
  jobs: Array<{ id: string; name: string; enabled: boolean; schedule: { expr: string } }>;
  onClose: () => void;
  onChange: () => void;
}) {
  const [tab, setTab] = useState<Tab>("tools");
  const [checking, setChecking] = useState(false);
  const [cleaning, setCleaning] = useState(false);

  const check = async () => {
    setChecking(true);
    try {
      await postJson("/api/machines/ai-tools/check", { machine: machine.id });
      onChange();
    } finally {
      setChecking(false);
    }
  };

  return (
    <aside className="ui-card-shell flex flex-col gap-4 p-4" aria-label={`${machine.name} detail`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-text-tertiary">{machine.kind}</p>
          <h2 className="text-base font-medium text-text-primary">{machine.name}</h2>
          {machine.size && <p className="text-sm text-text-secondary">{machine.size}</p>}
        </div>
        <button type="button" className="ui-btn-ghost min-h-11 px-3" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="flex gap-2">
        {(
          [
            ["tools", "AI tools"],
            ["health", "Health"],
            ["scheduled", "Scheduled"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={cn("ui-btn-chip min-h-11", tab === id && "ui-btn-secondary")}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "tools" && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-secondary">
            AI tools on this machine <WhereFrom of="machine-tools" readAt={machine.lastSeen} />
            {machine.toolsChecked ? ` · ${machine.toolsChecked}` : ""}
          </p>
          <ul className="flex flex-col gap-3">
            {machine.tools.map((tool) => (
              <li key={tool.id} className="border-b border-border-subtle pb-3">
                <p className="font-medium text-text-primary">{tool.label}</p>
                <p className="text-sm text-text-secondary">
                  {tool.status}
                  {tool.facts ? ` · ${tool.facts}` : ""}
                </p>
                {tool.note && <p className="text-sm text-text-tertiary">{tool.note}</p>}
              </li>
            ))}
          </ul>
          <p className="text-sm text-text-tertiary">
            Paid by is how the tool is signed in: a subscription, a key, or a Loki plan.
          </p>
          <Link href="/models" className="ui-btn-secondary min-h-11 self-start">
            Models and prices
          </Link>
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            onClick={check}
            disabled={checking || !machine.online}
          >
            {checking ? "Checking…" : "Check AI tools now"}
          </button>
        </div>
      )}

      {tab === "health" && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-secondary">In plain words</p>
          <HealthRow
            name="Disk"
            text={machine.disk ?? "Not reported"}
            look={(machine.diskUsed ?? 0) >= 0.8}
          />
          <HealthRow
            name="Memory"
            text={machine.memory ?? "Not reported"}
            look={(machine.memoryUsed ?? 0) >= 0.8}
          />
          <HealthRow
            name="Swap"
            text={machine.swapMeter ?? machine.swap ?? "Not reported"}
            look={(machine.swapUsed ?? 0) >= 0.8}
          />
          {machine.busy && <HealthRow name="Load" text={machine.busy} look={false} />}
          <HealthRow
            name="AI tool sessions"
            text={
              machine.sessionRows.length ? `${machine.sessionRows.length} open` : "None running"
            }
            look={false}
          />
          {machine.containers && (
            <HealthRow name="Containers" text={machine.containers} look={false} />
          )}
          {machine.runnerLimits && (
            <div>
              <HealthRow
                name="Limits"
                text={`${machine.runnerLimits.workingMax} working at once · ${gb(machine.runnerLimits.boxMemoryMb)} for each session, warned at 80% · ${gb(machine.runnerLimits.minAvailableMb)} free before one starts`}
                look={false}
              />
              <LimitsPanel machineId={machine.id} now={machine.runnerLimits} />
            </div>
          )}
          {products && <LiveProducts {...products} readAt={machine.lastSeen} />}
          <p className="text-sm text-text-tertiary">
            Read from this machine
            {machine.lastSeen ? "" : ", time not reported"}.{" "}
            <WhereFrom of="machine-disk" readAt={machine.lastSeen} />
          </p>
          {(machine.diskUsed ?? 0) >= 0.8 && (
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              onClick={() => setCleaning(true)}
            >
              Free disk
            </button>
          )}
          {cleaning && (
            <CleanupPanel
              machineId={machine.id}
              last={machine.lastCleanup ?? null}
              onDone={onChange}
            />
          )}
        </div>
      )}

      {tab === "scheduled" && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-secondary">Jobs on this account</p>
          {jobs.length === 0 ? (
            <p className="text-sm text-text-tertiary">No scheduled jobs are listed.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {jobs.map((job) => (
                <li key={job.id}>
                  <p className="font-medium text-text-primary">{job.name}</p>
                  <p className="text-sm text-text-secondary">
                    {job.enabled ? "On" : "Paused"}
                    {job.schedule?.expr ? ` · ${job.schedule.expr}` : " · next run not checked"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </aside>
  );
}

const gb = (mb: number) => `${Math.round((mb / 1024) * 10) / 10} GB`;

function HealthRow({ name, text, look }: { name: string; text: string; look: boolean }) {
  return (
    <p className="text-sm">
      <span className={look ? "font-medium text-status-warning" : "text-text-primary"}>{name}</span>
      <span className="block text-text-secondary">{text}</span>
    </p>
  );
}
