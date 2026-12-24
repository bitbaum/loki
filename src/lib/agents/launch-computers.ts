/**
 * Each of an account's own computers as its own choice in New session (R915).
 * The machine reports keep one row for "local", so two laptops used to be one
 * line, and which of them opened the session was luck. An account with one
 * computer sees what it always saw. Pure.
 */
import type { MachineRow } from "@/db/schema/machines";
import { knownMachines, mainMachine } from "@/lib/machines/identity";
import { buildLaunchMachine, type LaunchMachineView } from "./launch-options";

export function withEachComputer(
  machines: readonly LaunchMachineView[],
  rows: readonly MachineRow[],
  more: {
    turnedOn: readonly string[];
    timeZone?: string;
    now?: number;
    /** Whose full report "local" is; absent: read from its name. */
    reported?: { hostname: string | null; id?: string | null };
  },
): LaunchMachineView[] {
  const now = more.now ?? Date.now();
  const computers = knownMachines(
    rows.filter((r) => r.channel === "local"),
    now,
  ).filter((c) => !c.legacy);
  if (computers.length < 2) return [...machines];
  const local = machines.find((m) => m.id === "local") ?? null;
  const main = local && mainMachine(computers, more.reported ?? { hostname: local.name });
  const each = computers.map((c): LaunchMachineView => {
    // The full report is of this one: it knows its open sessions by name.
    if (local && main?.id === c.id) return { ...local, name: c.name, computer: c.id };
    const row = rows.find((r) => r.machineId === c.id)!;
    const view = buildLaunchMachine({
      id: "local",
      snapshot: {
        channel: "local",
        observedAt: row.lastSeenAt,
        providerInventory: row.aiTools,
        machine: row.info,
      },
      connected: c.online,
      allowed: true,
      name: c.name,
      turnedOn: more.turnedOn,
      timeZone: more.timeZone,
      now,
    });
    return {
      ...view,
      computer: c.id,
      brief: true,
      sessionCount: row.info?.sessions?.sessions.length ?? view.sessionCount,
    };
  });
  return [...machines.filter((m) => m.id !== "local"), ...each];
}
