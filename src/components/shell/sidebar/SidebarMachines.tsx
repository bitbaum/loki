"use client";

import Link from "next/link";
import { useDesktopConnection } from "@/components/desktop/use-desktop-connection";
import { useStatus } from "@/hooks/use-status";
import { machineLine } from "@/lib/status/model";
import { cn } from "@/lib/utils";

const DESKTOP_LOST = "Loki Desktop cannot reach Loki";

/**
 * One line per machine where sessions run, at the foot of the sidebar
 * (redesign PRD section 4). Each is named by its own name and says what the
 * Compute page says of it: both read the one status model. A machine that works
 * on one session opens that session, to watch it.
 *
 * Inside Loki Desktop it also says when this computer cannot reach Loki, which
 * the status model can only see as a machine that is off.
 */
export function SidebarMachines({ collapsed }: { collapsed: boolean }) {
  const { status, stale } = useStatus();
  const machines = status?.machines ?? [];
  const desktop = useDesktopConnection();
  if (machines.length === 0 && desktop !== "error") return null;
  return (
    <ul className="ui-sidebar-machines" aria-label="Compute">
      {machines.map((m) => {
        const name = m.name ?? "A computer with no name";
        // An answer older than three polls is not the machine's state now.
        const line = stale ? "Not read for a while" : machineLine(m);
        const working =
          stale || !m.takesWork ? [] : m.sessions.filter((s) => s.state === "working");
        return (
          <li key={m.channel}>
            <Link
              href={
                working.length === 1
                  ? `/terminal?tab=${encodeURIComponent(working[0]!.tab)}`
                  : "/compute"
              }
              className={cn("ui-sidebar-machine", collapsed && "ui-sidebar-machine-folded")}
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
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {!collapsed && <span className="shrink-0 text-text-tertiary">{line}</span>}
            </Link>
          </li>
        );
      })}
      {desktop === "error" && (
        <li>
          <Link
            href="/compute"
            className={cn("ui-sidebar-machine", collapsed && "ui-sidebar-machine-folded")}
            title={DESKTOP_LOST}
            aria-label={DESKTOP_LOST}
          >
            <span className="ui-dot ui-dot-negative" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{DESKTOP_LOST}</span>
          </Link>
        </li>
      )}
    </ul>
  );
}
