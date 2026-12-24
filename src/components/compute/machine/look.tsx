import { Cloud, Laptop, Monitor, Server, type LucideIcon } from "lucide-react";
import type { MachineCard } from "@/app/api/machines/route";
import type { MachineLook } from "@/lib/machines/about";
import { MACHINE_NOT_CONNECTED } from "@/lib/status/model";
import { timeAgo } from "@/lib/dates";
import { cn } from "@/lib/utils";

const ICONS: Record<MachineLook, LucideIcon> = {
  laptop: Laptop,
  desktop: Monitor,
  server: Server,
  cloud: Cloud,
};

/** The machine's picture: its form at a glance, large enough to tell apart. */
export function MachinePicture({ look, on }: { look: MachineLook; on: boolean }) {
  const Icon = ICONS[look];
  return (
    <span className={cn("ui-mlook", on && "ui-mlook-on")} aria-hidden="true">
      <Icon className="h-7 w-7" strokeWidth={1.5} />
    </span>
  );
}

export const machineHref = (key: string) => `/compute/machines/${encodeURIComponent(key)}`;

/** On or not, in words. Off says since when: "Off" alone reads the same after
 *  a minute and a month. */
export function MachineState({
  m,
}: {
  m: Pick<MachineCard, "online" | "takesWork" | "stateLine" | "lastSeen">;
}) {
  // Reporting with its connection down takes no work: never a green light.
  const works = m.online && m.takesWork;
  return (
    <span className={cn("ui-mstate", works && "ui-mstate-on")}>
      <span
        className={cn(
          "ui-dot",
          works ? "ui-dot-positive" : m.online ? "ui-dot-warning" : "ui-dot-neutral",
        )}
        aria-hidden="true"
      />
      {works
        ? m.stateLine
        : m.online
          ? MACHINE_NOT_CONNECTED
          : m.lastSeen
            ? `Off · ${timeAgo(Date.parse(m.lastSeen))}`
            : "Never connected"}
    </span>
  );
}
