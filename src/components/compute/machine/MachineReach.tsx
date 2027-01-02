"use client";

import type { MachineCard } from "@/app/api/machines/route";
import { CopyableCommand } from "@/components/control/CopyableCommand";
import { Section } from "@/components/ui/section-heading";
import { MACHINES_COPY } from "@/config/machines";
import { machineReach, type ReachState } from "@/lib/machines/reach";
import { cn } from "@/lib/utils";

const DOT: Record<ReachState, string> = {
  ready: "ui-dot-positive",
  todo: "ui-dot-warning",
  no: "ui-dot-neutral",
  unknown: "ui-dot-neutral",
};

/**
 * What can be done with this computer from another device: one row per part,
 * each with its own state and, under it, what happens there or what to do
 * first. Shown while the computer is on, from what it last said itself.
 */
export function MachineReach({ machine }: { machine: MachineCard }) {
  if (machine.id === "cloud") return null;
  const parts = machineReach({
    name: machine.name,
    online: machine.online,
    takesWork: machine.takesWork,
    version: machine.version,
    screen: machine.screen,
    osName: machine.about.osName,
    headless: machine.server,
    allowViewAway: machine.allowViewAway,
    allowControlAway: machine.allowControlAway,
  });
  if (!parts) return null;

  return (
    <Section title={MACHINES_COPY.profile.reach.title} className="flex flex-col gap-3">
      <div className="ui-mrow divide-y divide-border-subtle">
        {parts.map((part) => (
          <div key={part.id} className="flex flex-col gap-1 px-4 py-2.5 text-sm">
            <div className="flex items-center gap-2">
              <span className={cn("ui-dot shrink-0", DOT[part.state])} aria-hidden="true" />
              <span className="min-w-0 flex-1 font-medium text-text-primary">{part.label}</span>
              <span
                className={cn(
                  "shrink-0 text-xs",
                  part.state === "todo" ? "text-status-warning" : "text-text-secondary",
                )}
              >
                {part.word}
              </span>
            </div>
            {part.note && (
              <p className="break-words pl-4 text-xs text-text-tertiary">{part.note}</p>
            )}
            {part.command && (
              <div className="pl-4">
                <CopyableCommand command={part.command} />
              </div>
            )}
          </div>
        ))}
      </div>
    </Section>
  );
}
