"use client";

import type { MachineCard } from "@/app/api/machines/route";
import { CleanupPanel } from "@/components/machines/CleanupPanel";
import { ComputeMeter } from "@/components/redesign/compute/ComputeMeter";
import { MachineCare } from "@/components/redesign/compute/MachineCare";
import { Section } from "@/components/ui/section-heading";
import { WhereFrom } from "@/components/ui/where-from";
import { MACHINES_COPY } from "@/config/machines";
import { healCheckDidNotRun, healCheckWords } from "@/lib/heal-check";
import { FactList } from "./MachineFacts";
import { UpdateMachine } from "./UpdateMachine";

const C = MACHINES_COPY.profile;

/** How the machine is doing: what is left, what it needs and what helps. */
export function MachineNow({
  machine,
  restartWaiting,
  onChange,
}: {
  machine: MachineCard;
  /** The sessions this machine's own update waits for. */
  restartWaiting?: string[] | null;
  onChange: () => void;
}) {
  const check = machine.healCheck;
  const waits = machine.online && restartWaiting?.length ? restartWaiting : null;
  const facts = [
    { label: "Load", value: machine.online ? machine.busy : null },
    { label: C.facts.battery, value: machine.online ? machine.about.battery : null },
    {
      label: "Update",
      value:
        waits &&
        `Waiting to restart because of ${waits.join(", ")}. ${machine.name} updates itself when ${
          waits.length === 1 ? "it finishes" : "they finish"
        }. Nothing is stopped for it.`,
    },
  ].flatMap((f) => (f.value ? [{ label: f.label, value: f.value }] : []));
  return (
    <Section
      title={C.now}
      right={<WhereFrom of="machine-memory" readAt={machine.lastSeen} />}
      className="flex flex-col gap-3"
    >
      {!machine.online && <p className="text-sm text-text-secondary">{C.offNow}</p>}
      <MachineCare care={machine.care} machine={machine} />
      <UpdateMachine machine={machine} />
      {machine.about.osUpdate?.ready && (
        <div className="ui-mrow gap-1 p-4" role="status">
          <p className="font-medium text-text-primary">
            {machine.about.osName ?? "Tlonix"} update is ready
          </p>
          <p className="text-sm text-text-secondary">
            Restart {machine.name} or run <code>tlonix update</code> to switch to the newer build
            {machine.about.osUpdate.changeCount > 0
              ? ` (${machine.about.osUpdate.changeCount} package updates)`
              : ""}
            .
          </p>
        </div>
      )}
      <div className="ui-mrow gap-4 p-4 sm:flex-row">
        <ComputeMeter
          label="Disk"
          line={machine.disk}
          used={machine.diskUsed}
          of="machine-disk"
          readAt={machine.lastSeen}
        />
        <ComputeMeter
          label="Memory"
          line={machine.memory}
          used={machine.memoryUsed}
          of="machine-memory"
          readAt={machine.lastSeen}
        />
        <ComputeMeter
          label="Swap"
          line={machine.swapMeter ?? machine.swap}
          used={machine.swapUsed ?? null}
          of="machine-memory"
          readAt={machine.lastSeen}
        />
      </div>
      <FactList facts={facts} />
      {check && (
        <p className="text-sm text-text-secondary">
          <span className="text-text-primary">Self-check</span>{" "}
          <WhereFrom of="machine-heal-check" readAt={check.at} />
          <span
            className={
              check.ok || healCheckDidNotRun(check) ? "block" : "block text-status-warning"
            }
          >
            {healCheckWords(check)}
          </span>
        </p>
      )}
      {machine.online && machine.lastCleanup !== undefined && (
        <div id="machine-cleanup">
          <CleanupPanel
            machineId={machine.id}
            computer={machine.computer}
            last={machine.lastCleanup}
            onDone={onChange}
          />
        </div>
      )}
    </Section>
  );
}
