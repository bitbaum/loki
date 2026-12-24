import { RUNNER_OFFLINE_THRESHOLD_MS } from "@/lib/constants/runner";

/**
 * A machine's own identity (PRD compute-continuity R914).
 *
 * Until now a machine was its channel: "local" or "cloud". Two laptops on one
 * account were one row, each overwriting the other's readings. A runner now
 * mints an id once, keeps it on its disk and sends it with every heartbeat.
 * A runner that sends none keeps working exactly as before and is known as
 * `legacy:<channel>`.
 *
 * Pure. The id is an opaque label the runner chose: it names a machine, it
 * proves nothing, and no permission may ever be decided from it alone.
 */
export const MACHINE_ID_RE = /^[a-z0-9][a-z0-9-]{7,63}$/;
export const legacyMachineId = (channel: string) => `legacy:${channel}`;

/** The id a heartbeat carries, or the legacy one for its channel. */
export function machineIdOf(sent: unknown, channel: string): string {
  if (typeof sent === "string") {
    const id = sent.trim().toLowerCase();
    if (MACHINE_ID_RE.test(id)) return id;
  }
  return legacyMachineId(channel);
}

export const isLegacyMachineId = (id: string) => id.startsWith("legacy:");

/**
 * A machine that has not been heard from for this long is shown as off. The
 * same limit as everywhere else: a runner with nothing to say speaks every
 * five minutes, and a shorter limit showed a computer that was on as off.
 */
export const MACHINE_ONLINE_MS = RUNNER_OFFLINE_THRESHOLD_MS;

export type KnownMachine = {
  id: string;
  channel: string;
  /** The machine's own name, or null when its runner sends none. */
  name: string | null;
  runnerVersion: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  online: boolean;
  /** An older runner that sends no id: every such runner on a channel is one row. */
  legacy: boolean;
  cpus: number | null;
  memTotalMb: number | null;
  platform: string | null;
  gpus?: string[];
  /** What it said about itself at its last heartbeat; null when it said nothing. */
  load1: number | null;
  memAvailableMb: number | null;
  diskFreeMb: number | null;
};

type Row = {
  machineId: string;
  channel: string;
  name: string | null;
  runnerVersion: string | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
  info: {
    cpus?: number;
    memTotalMb?: number;
    platform?: string;
    gpus?: { name: string }[];
    load1?: number | null;
    memAvailableMb?: number;
    diskFreeMb?: number;
  } | null;
};

/**
 * The machines of an account, the ones on now first, then most recently seen.
 * A legacy row is left out once a runner on the same channel sends its own id
 * and the legacy one has gone quiet: it is the same computer, updated.
 */
export function knownMachines(rows: readonly Row[], now: number): KnownMachine[] {
  const all = rows.map((r): KnownMachine => ({
    id: r.machineId,
    channel: r.channel,
    name: r.name,
    runnerVersion: r.runnerVersion,
    firstSeenAt: r.firstSeenAt.toISOString(),
    lastSeenAt: r.lastSeenAt.toISOString(),
    online: now - r.lastSeenAt.getTime() <= MACHINE_ONLINE_MS,
    legacy: isLegacyMachineId(r.machineId),
    cpus: r.info?.cpus ?? null,
    memTotalMb: r.info?.memTotalMb ?? null,
    platform: r.info?.platform ?? null,
    load1: r.info?.load1 ?? null,
    memAvailableMb: r.info?.memAvailableMb ?? null,
    diskFreeMb: r.info?.diskFreeMb ?? null,
    ...(r.info?.gpus ? { gpus: r.info.gpus.map((gpu) => gpu.name) } : {}),
  }));
  const named = new Set(all.filter((m) => !m.legacy).map((m) => m.channel));
  return all
    .filter((m) => !(m.legacy && !m.online && named.has(m.channel)))
    .sort(
      (a, b) =>
        Number(b.online) - Number(a.online) || Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt),
    );
}

/**
 * Which of an account's computers the full report came from. The report names
 * no id, only the computer's own name; two of one name are told apart by who
 * spoke last, which is whose report it is.
 */
export function mainMachine(
  known: readonly KnownMachine[],
  reportedName: string | null,
): KnownMachine | null {
  const same = known.filter((m) => m.name !== null && m.name === reportedName);
  return (
    [...same].sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))[0] ??
    known.find((m) => m.legacy) ??
    null
  );
}

/**
 * May this computer take this command (R915)? A command that names no
 * computer is for any of them; one that names a computer is for that one
 * alone. The claim query says the same in SQL (db/queries/pending-commands).
 */
export function mayClaim(addressedTo: string | null | undefined, poller: string): boolean {
  return !addressedTo || addressedTo === poller;
}
