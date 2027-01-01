import { machineLine, type MachineStatus, type Status } from "./model";
import { currentRows, isLegacyMachineId, MACHINE_ONLINE_MS } from "@/lib/machines/identity";
import { machineHref } from "@/lib/machines/machine-href";
import { namesOfMachines, type NamedRow } from "@/lib/machines/names";

type Computer = NonNullable<Status["computers"]>[number];

/**
 * The person's own computers, one for each row of the machines table, by its
 * machine id. The full report (runtime_snapshots) is one row for the whole
 * local channel, so a list made from it only ever held the computer that
 * spoke last.
 */
export function computersFrom(rows: readonly NamedRow[], now: number): Computer[] {
  const current = currentRows(rows, now);
  const names = namesOfMachines(current);
  return current
    .filter((row) => row.channel === "local")
    .map((row) => ({
      id: row.machineId,
      name: names.byId[row.machineId]!,
      on: now - row.lastSeenAt.getTime() <= MACHINE_ONLINE_MS,
    }));
}

/** The sidebar's lines: every computer, with what the full report adds to the one it is about. */
export function sidebarComputers(status: Pick<Status, "machines" | "computers"> | null) {
  if (!status) return [];
  const computers = status.computers ?? [];
  // A report that names no computer comes from an older Loki Desktop, which
  // has the one row without an id of its own.
  const reportOf = (c: Computer) =>
    status.machines.find(
      (m) => m.channel !== "cloud" && (m.computer ? m.computer === c.id : isLegacyMachineId(c.id)),
    );
  const rows = computers.map((c) => lineOf(c, reportOf(c)));
  for (const m of status.machines) {
    if (m.channel === "cloud") rows.push(lineOf({ id: "cloud", name: m.name, on: m.on }, m));
    else if (m.computer ? computers.length === 0 : !computers.some((c) => isLegacyMachineId(c.id)))
      // No row for it yet. One that names a computer no longer the person's is left out.
      rows.push(lineOf({ id: m.computer ?? m.channel, name: m.name, on: m.on }, m));
  }
  return rows.sort(
    (a, b) =>
      Number(b.key === "cloud") - Number(a.key === "cloud") ||
      Number(b.on) - Number(a.on) ||
      (a.name ?? "").localeCompare(b.name ?? ""),
  );
}

function lineOf(c: { id: string; name: string | null; on: boolean }, m?: MachineStatus) {
  const cloud = c.id === "cloud";
  const overview = c.id === "local" ? "/compute" : machineHref(c.id);
  const working =
    m && c.on && m.on && m.takesWork ? m.sessions.filter((s) => s.state === "working") : [];
  const query = new URLSearchParams({ source: cloud ? "cloud" : "machine" });
  if (m?.computer) query.set("machine", m.computer);
  if (working.length === 1) query.set("tab", working[0]!.tab);
  return {
    key: c.id,
    name: c.name,
    on: c.on,
    line: m && m.on === c.on ? machineLine(m) : c.on ? "On" : "Off",
    overview,
    href: working.length === 1 ? "/terminal?" + query : overview,
  };
}
