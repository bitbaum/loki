"use client";

import { Cloud, Laptop, Server } from "lucide-react";
import type { FleetDeviceSummary } from "@/lib/machines/fleet-snapshot";
import type { TerminalSource } from "@/config/terminal-modes";
import { HOME_TAB } from "@/lib/home-terminal";
import { cn } from "@/lib/utils";

/**
 * Native-style horizontal device switcher strip for phones (<1024px):
 * 1 tap switches to any laptop, Tlonix computer, always-on Hetzner server, or
 * Loki Cloud and opens its terminal directly, showing live online/offline and
 * low-capacity cues.
 */
export function MobileDeviceStrip({
  devices,
  activeSource,
  activeMachineId,
  onSelectDevice,
}: {
  devices: readonly FleetDeviceSummary[];
  activeSource: TerminalSource;
  activeMachineId: string | null;
  onSelectDevice: (where: "cloud" | "machine", tab: string, machineId: string | null) => void;
}) {
  if (devices.length === 0) return null;
  return (
    <div
      className="ui-mobile-device-strip"
      role="navigation"
      aria-label="Your computers and servers"
    >
      {devices.map((d) => {
        const where: "cloud" | "machine" = d.channel === "cloud" ? "cloud" : "machine";
        const active =
          where === activeSource &&
          (d.channel === "cloud" ||
            (activeMachineId ? d.machineId === activeMachineId : !activeMachineId));
        const Icon = d.kind === "cloud" ? Cloud : d.kind === "server" ? Server : Laptop;
        const dotClass = !d.online
          ? "ui-dot-neutral"
          : d.offload
            ? "ui-dot-warning"
            : "ui-dot-positive";
        return (
          <button
            key={d.id}
            type="button"
            className={cn("ui-mobile-device-pill", active && "ui-mobile-device-pill-active")}
            aria-pressed={active}
            onClick={() => {
              if (typeof navigator !== "undefined" && "vibrate" in navigator) {
                navigator.vibrate(6);
              }
              onSelectDevice(where, HOME_TAB, d.machineId);
            }}
          >
            <span className={cn("ui-dot shrink-0", dotClass)} aria-hidden="true" />
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{d.name}</span>
          </button>
        );
      })}
    </div>
  );
}
