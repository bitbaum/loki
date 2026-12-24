/**
 * What a machine is called (redesign PRD 2.2): the name its person gave it,
 * else what it is, else its own host name (lib/machines/names). Loki's
 * servers are "Loki Cloud". Before a computer has reported, there is no name
 * to show, and the label says what kind of thing it is ("Computer"), never
 * "Your computer" or "This computer" as if that were its name.
 */
export const LOKI_CLOUD_NAME = "Loki Cloud";
/** A person's computer that has not told Loki its name yet. */
export const UNNAMED_COMPUTER = "Computer";

export type MachineNames = {
  cloud: string;
  /** The computer whose full report Loki holds: the one that spoke last. */
  local: string;
  /** Every machine by its own id; "local" is only one of them. */
  byId?: Readonly<Record<string, string>>;
  /** By host name, in lower case, where only one machine has it. */
  byHost?: Readonly<Record<string, string>>;
};

export const DEFAULT_MACHINE_NAMES: MachineNames = {
  cloud: LOKI_CLOUD_NAME,
  local: UNNAMED_COMPUTER,
};

/** The names from what the machines reported; a missing one keeps its kind word. */
export function machineNamesFrom(
  machines: ReadonlyArray<{ channel: string; name: string | null }> | null | undefined,
): MachineNames {
  const named = (channel: string) =>
    machines?.find((m) => m.channel === channel)?.name?.trim() || null;
  return { cloud: named("cloud") ?? LOKI_CLOUD_NAME, local: named("local") ?? UNNAMED_COMPUTER };
}

/** The name for a channel ("cloud", "local"), a Terminal source ("machine")
 *  or one machine's own id. */
export function machineNameFor(names: MachineNames, where: string): string {
  if (where === "cloud") return names.cloud;
  if (where === "local" || where === "machine") return names.local;
  return names.byId?.[where] ?? where;
}

/** Which machine something ran on, as it was written down at the time. */
export type RanOn = { channel?: string | null; hostname?: string | null; computer?: string | null };

/**
 * That machine's name today: by its id, else by its host name, so a renamed
 * computer is renamed in what it did before too. Null when neither was
 * written down: which computer it was is then not known, and not guessed.
 */
export function ranOnName(names: MachineNames, ranOn: RanOn | null | undefined): string | null {
  if (!ranOn) return null;
  if (ranOn.channel === "cloud") return names.cloud;
  const byId = ranOn.computer ? names.byId?.[ranOn.computer] : undefined;
  const host = ranOn.hostname?.trim() || null;
  return byId ?? (host ? (names.byHost?.[host.toLowerCase()] ?? host) : null);
}
