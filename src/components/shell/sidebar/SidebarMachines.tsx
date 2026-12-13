"use client";

import Link from "next/link";
import { useStatus } from "@/hooks/use-status";
import { machineLine } from "@/lib/status/model";
import { cn } from "@/lib/utils";

/**
 * One line per machine where sessions run, at the foot of the sidebar
 * (redesign PRD section 4). Each is named by its own name and says what the
 * Machines page says of it: both read the one status model.
 */
export function SidebarMachines({ collapsed }: { collapsed: boolean }) {
  const { status, stale } = useStatus();
  const machines = status?.machines ?? [];
  if (machines.length === 0) return null;
  return (
    <ul className="ui-sidebar-machines" aria-label="Machines">
      {machines.map((m) => {
        const name = m.name ?? "A computer with no name";
        // An answer older than three polls is not the machine's state now.
        const line = stale ? "Not read for a while" : machineLine(m);
        return (
          <li key={m.channel}>
            <Link
              href="/machines"
              className="ui-sidebar-machine"
              title={`${name}: ${line}`}
              aria-label={`${name}: ${line}`}
            >
              <span
                className={cn(
                  "ui-dot",
                  stale ? "ui-dot-neutral" : m.on ? "ui-dot-positive" : "ui-dot-neutral",
                )}
                aria-hidden="true"
              />
              {!collapsed && (
                <>
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <span className="shrink-0 text-text-tertiary">{line}</span>
                </>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
