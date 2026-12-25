/**
 * What each of an account's machines is called, everywhere (sidebar,
 * Terminal, Compute, New session, alerts, chat answers). In this order:
 *
 *   1. the name the person gave it,
 *   2. what it is: "Dell Latitude 5420",
 *   3. the name it gives itself (its host name).
 *
 * No two machines are called the same: of two alike, each also says its host
 * name, or a number in the order Loki first saw them, so a name stays with
 * its machine. Pure.
 */
import { LOKI_CLOUD_NAME, UNNAMED_COMPUTER, type MachineNames } from "@/lib/machine-name";
import { friendlyName, plainFact, type MachineProfile } from "./profile";

export type NamedRow = {
  machineId: string;
  channel: string;
  /** The machine's own host name. */
  name: string | null;
  displayName?: string | null;
  profile?: MachineProfile | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
  info?: { capacity?: { kind?: string } | null } | null;
};

export const MACHINE_NAME_MAX = 40;
export const MACHINE_NOTE_MAX = 280;

/** A name a person typed, as it is kept; null when there is nothing in it. */
export const cleanMachineName = (raw: string): string | null =>
  plainFact(raw, MACHINE_NAME_MAX) ?? null;

const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
  Boolean(a && b) && a!.trim().toLowerCase() === b!.trim().toLowerCase();

/** A server the person connected; its reports come in on "local" too. */
export const isServerRow = (row: Pick<NamedRow, "info">): boolean =>
  row.info?.capacity?.kind === "server";

/**
 * Listed under Servers? What it says it is comes first: a laptop that joined
 * with a code connects the way a server does, and is still a laptop.
 */
export function isServerMachine(row: Pick<NamedRow, "info" | "profile">): boolean {
  const form = row.profile?.form;
  if (form === "laptop" || form === "desktop") return false;
  // A virtual machine is one when it joined as one: with Loki Desktop open in
  // it, somebody sits at it.
  return isServerRow(row) || form === "server";
}

/** The other machine that already has this name, if any: a chosen name is one machine's. */
export function nameTaken(rows: readonly NamedRow[], machineId: string, name: string): boolean {
  return rows.some((r) => r.machineId !== machineId && same(r.displayName, name));
}

export function namesOfMachines(rows: readonly NamedRow[]): Required<MachineNames> {
  // An older runner's row last: updated, the same computer keeps its plain name.
  const legacy = (r: NamedRow) => Number(r.machineId.startsWith("legacy:"));
  const inOrder = [...rows].sort(
    (a, b) =>
      legacy(a) - legacy(b) ||
      a.firstSeenAt.getTime() - b.firstSeenAt.getTime() ||
      a.machineId.localeCompare(b.machineId),
  );
  const byId: Record<string, string> = {};
  const taken = new Set<string>();
  const give = (row: NamedRow, name: string) => {
    byId[row.machineId] = name;
    taken.add(name.toLowerCase());
  };
  for (const row of inOrder) if (row.displayName?.trim()) give(row, row.displayName.trim());

  const own = (row: NamedRow) => row.name?.trim() || null;
  const base = (row: NamedRow) =>
    row.channel === "cloud"
      ? LOKI_CLOUD_NAME
      : (friendlyName(row.profile) ?? own(row) ?? UNNAMED_COMPUTER);
  const rest = inOrder.filter((row) => !byId[row.machineId]);
  for (const row of rest) {
    const name = base(row);
    const alike = rest.some((r) => r !== row && same(base(r), name));
    const host = own(row);
    const told =
      (alike || taken.has(name.toLowerCase())) && host && !same(host, name)
        ? `${name} (${host})`
        : name;
    let unique = told;
    for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${told} ${n}`;
    give(row, unique);
  }

  // A run records the host name too: it names a machine when only one has it.
  const byHost: Record<string, string> = {};
  for (const row of inOrder) {
    const host = own(row)?.toLowerCase();
    if (!host || row.channel === "cloud") continue;
    if (inOrder.some((r) => r !== row && r.channel !== "cloud" && same(own(r), host))) continue;
    byHost[host] = byId[row.machineId]!;
  }

  const latest = (pick: (row: NamedRow) => boolean) =>
    [...rows].filter(pick).sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())[0];
  const cloud = latest((r) => r.channel === "cloud");
  // A server writes only its own row: what "local" shows is a computer's report.
  const local = latest((r) => r.channel === "local" && !isServerRow(r));
  return {
    cloud: cloud ? byId[cloud.machineId]! : LOKI_CLOUD_NAME,
    local: local ? byId[local.machineId]! : UNNAMED_COMPUTER,
    byId,
    byHost,
  };
}
