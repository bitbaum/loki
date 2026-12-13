/**
 * What a machine is called (redesign PRD 2.2): its own name. Loki's servers
 * are "Loki Cloud"; a person's computer is its hostname, as its runner
 * reported it. Before a computer has reported, there is no name to show, and
 * the label says what kind of thing it is ("Computer"), never "Your computer"
 * or "This computer" as if that were its name.
 */
export const LOKI_CLOUD_NAME = "Loki Cloud";
/** A person's computer that has not told Loki its name yet. */
export const UNNAMED_COMPUTER = "Computer";

export type MachineNames = { cloud: string; local: string };

export const DEFAULT_MACHINE_NAMES: MachineNames = {
  cloud: LOKI_CLOUD_NAME,
  local: UNNAMED_COMPUTER,
};

/** The names from what the machines reported; a missing one keeps its kind word. */
export function machineNamesFrom(
  machines: ReadonlyArray<{ channel: string; name: string | null }> | null | undefined,
): MachineNames {
  const local = machines?.find((m) => m.channel === "local")?.name?.trim();
  return { cloud: LOKI_CLOUD_NAME, local: local || UNNAMED_COMPUTER };
}

/** The name for a channel ("cloud", "local") or a Terminal source ("machine"). */
export function machineNameFor(names: MachineNames, where: string): string {
  if (where === "cloud") return names.cloud;
  if (where === "local" || where === "machine") return names.local;
  return where;
}
