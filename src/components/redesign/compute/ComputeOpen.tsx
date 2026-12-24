"use client";

import { useState, type ComponentProps } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { MachineCard } from "@/app/api/machines/route";
import { CleanupPanel } from "@/components/machines/CleanupPanel";
import { LimitsPanel } from "@/components/machines/LimitsPanel";
import { LiveProducts } from "@/components/machines/LiveProducts";
import { CheckAiToolsButton, QueueView, ToolRow } from "@/components/machines/MachineCardView";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { Segmented } from "@/components/ui/segmented";
import { WhereFrom } from "@/components/ui/where-from";
import { MACHINES_COPY as C } from "@/config/machines";
import { describeCron } from "@/lib/cron-words";
import { healCheckWords } from "@/lib/heal-check";
import { MachineCare } from "./MachineCare";
import { MachineProjects } from "./MachineProjects";

/** Read when its tab is opened: most computers are shared with nobody. */
const MachineSharing = dynamic(() => import("./MachineSharing"));

type Tab = "tools" | "health" | "scheduled" | "share";

const TABS: { id: Tab; label: string }[] = [
  { id: "tools", label: "AI tools" },
  { id: "health", label: "Health" },
  { id: "scheduled", label: "Scheduled" },
];
/** Only a computer of the person's own: Loki Cloud is not theirs to share. */
const SHARE_TAB: { id: Tab; label: string } = { id: "share", label: "Share" };

/**
 * One machine, opened from its row: which AI tool works there, when a limit
 * resets, what it needs, and what to press about each. A sheet, so it opens
 * where the person tapped; beside the list it landed far below it on a phone.
 */
export function ComputeOpen({
  machine,
  jobs,
  products,
  startAt = "tools",
  onClose,
  onChange,
}: {
  machine: MachineCard;
  jobs: Array<{ id: string; name: string; enabled: boolean; schedule: { expr: string } }>;
  /** The live products on this server, for the account it belongs to. */
  products?: Pick<ComponentProps<typeof LiveProducts>, "swap" | "limits">;
  startAt?: "tools" | "health" | "share";
  onClose: () => void;
  onChange: () => void;
}) {
  const [tab, setTab] = useState<Tab>(
    startAt === "share" && !machine.shareable ? "tools" : startAt,
  );
  // The terminal lists the sessions of the computer that spoke last; another
  // one's would open on the wrong machine.
  const terminalHref = machine.sessionsUnread
    ? undefined
    : `/terminal?source=${machine.id === "cloud" ? "cloud" : "machine"}`;

  return (
    <DetailSheet
      title={machine.name}
      subtitle={[machine.kind, machine.size].filter(Boolean).join(" · ")}
      size="lg"
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <Segmented
          label="What to see"
          options={machine.shareable ? [...TABS, SHARE_TAB] : TABS}
          value={tab}
          onChange={(id) => setTab(id as Tab)}
        />

        {tab === "tools" && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-text-secondary">
              AI tools on this machine <WhereFrom of="machine-tools" readAt={machine.lastSeen} />
              {machine.toolsChecked ? ` · ${machine.toolsChecked}` : ""}
            </p>
            <ul className="ui-machine-engines" aria-label={C.tools.title}>
              {machine.tools.map((tool) => (
                <ToolRow
                  key={tool.id}
                  t={tool}
                  onChange={onChange}
                  terminalHref={terminalHref}
                  machineId={machine.online ? machine.id : undefined}
                  computer={machine.computer}
                />
              ))}
            </ul>
            <p className="text-sm text-text-tertiary">{C.tools.paidBy}</p>
            <div className="flex flex-wrap items-center gap-2">
              {machine.online ? (
                <CheckAiToolsButton
                  machineId={machine.id}
                  computer={machine.computer}
                  lastSeen={machine.lastSeen}
                  onDone={onChange}
                />
              ) : (
                <p className="text-sm text-text-secondary">{C.known.offNow}</p>
              )}
              <Link href="/models" className="ui-btn-secondary min-h-11">
                {C.tools.modelsLink}
              </Link>
              {terminalHref && (
                <Link href={terminalHref} className="ui-btn-secondary min-h-11">
                  Open its terminal
                </Link>
              )}
            </div>
            {machine.computer && (
              <MachineProjects computer={machine.computer} server={machine.server ?? false} />
            )}
            {machine.sessionsUnread && (
              <p className="text-sm text-text-secondary">{C.known.sessionsUnread}</p>
            )}
          </div>
        )}

        {tab === "health" && (
          <div className="flex flex-col gap-3">
            <MachineCare care={machine.care} />
            <HealthRow
              name="Disk"
              text={machine.disk ?? C.facts.readingMissing}
              look={(machine.diskUsed ?? 0) >= 0.8}
            />
            <HealthRow
              name="Memory"
              text={machine.memory ?? C.facts.readingMissing}
              look={(machine.memoryUsed ?? 0) >= 0.8}
            />
            <HealthRow
              name="Swap"
              text={machine.swapMeter ?? machine.swap ?? C.facts.readingMissing}
              look={(machine.swapUsed ?? 0) >= 0.8}
            />
            {machine.busy && <HealthRow name="Load" text={machine.busy} look={false} />}
            <HealthRow name="AI tool sessions" text={sessionsWords(machine)} look={false} />
            {machine.healCheck && (
              <HealthRow
                name="Self-check"
                text={healCheckWords(machine.healCheck)}
                look={!machine.healCheck.ok}
              />
            )}
            {machine.software && (
              <HealthRow
                name={C.facts.software}
                text={[machine.software.installed, machine.software.missing, machine.software.read]
                  .filter(Boolean)
                  .join(" · ")}
                look={false}
              />
            )}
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
                {!machine.sessionsUnread && (
                  <LimitsPanel machineId={machine.id} now={machine.runnerLimits} />
                )}
              </div>
            )}
            {products && <LiveProducts {...products} readAt={machine.lastSeen} />}
            <p className="text-sm text-text-tertiary">
              Read from this machine
              {machine.lastSeen ? "" : ", time not reported"}.{" "}
              <WhereFrom of="machine-disk" readAt={machine.lastSeen} />
            </p>
            {machine.queue && <QueueView queue={machine.queue} readAt={machine.lastSeen} />}
            {machine.online && machine.lastCleanup !== undefined && (
              <CleanupPanel
                machineId={machine.id}
                computer={machine.computer}
                last={machine.lastCleanup}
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
                      {job.schedule.expr
                        ? ` · ${describeCron(job.schedule.expr) ?? "at its own times"}`
                        : " · no time set"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === "share" && <MachineSharing computer={machine.computer} name={machine.name} />}
      </div>
    </DetailSheet>
  );
}

const gb = (mb: number) => `${Math.round((mb / 1024) * 10) / 10} GB`;

/** How many sessions are open there; for another computer, how many work. */
export function sessionsWords(
  m: Pick<MachineCard, "sessionsUnread" | "placesTaken" | "online" | "sessionRows">,
): string {
  if (m.sessionsUnread) {
    if (!m.online || m.placesTaken == null) return C.facts.readingMissing;
    return m.placesTaken ? `${m.placesTaken} working` : "None working";
  }
  return m.sessionRows.length ? `${m.sessionRows.length} open` : "None running";
}

function HealthRow({ name, text, look }: { name: string; text: string; look: boolean }) {
  return (
    <p className="text-sm">
      <span className={look ? "font-medium text-status-warning" : "text-text-primary"}>{name}</span>
      <span className="block text-text-secondary">{text}</span>
    </p>
  );
}
