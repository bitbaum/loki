import { RUNNER_OFFLINE_THRESHOLD_MS } from "@/lib/constants/runner";
import { namesOfMachines, type NamedRow } from "@/lib/machines/names";

/**
 * A machine's own identity (PRD compute-continuity R914).
 *
 * Until now a machine was its channel: "local" or "cloud". Two laptops on one
 * account were one row, each overwriting the other's readings. A runner now
 * mints an id once, keeps it on its disk and sends it with every heartbeat.
 * A runner that sends none keeps working exactly as before and is known as
 * `legacy:<channel>`.
 *
 * Pure. A paired machine's id is issued by the server at the one-time yes,
 * together with a per-machine key. An older runner may still send an id it
 * chose: that id names a machine, it proves nothing, and no permission may
 * ever be decided from it alone. Host actions need the pairing key.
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
  /** What it is called (lib/machines/names): never a second machine's name. */
  name: string;
  /** The name it gives itself, or null when its runner sends none. */
  host: string | null;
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

type Row = Omit<NamedRow, "info"> & {
  runnerVersion: string | null;
  info: {
    capacity?: { kind?: string } | null;
    cpus?: number;
    memTotalMb?: number;
    platform?: string;
    gpus?: { name: string }[];
    load1?: number | null;
    memAvailableMb?: number;
    diskFreeMb?: number;
  } | null;
};

const onAt = (row: Pick<Row, "lastSeenAt">, now: number) =>
  now - row.lastSeenAt.getTime() <= MACHINE_ONLINE_MS;

/**
 * The rows that are machines of their own. An older runner's row goes once it
 * is quiet and the same computer sends its own id: it was updated. A second
 * computer that is only off keeps its row: a new laptop used to hide the old
 * one, because any id on the channel counted as the update.
 */
export function currentRows<R extends Pick<Row, "machineId" | "channel" | "name" | "lastSeenAt">>(
  rows: readonly R[],
  now: number,
): R[] {
  const host = (r: R) => r.name?.trim().toLowerCase() || null;
  return rows.filter(
    (row) =>
      !isLegacyMachineId(row.machineId) ||
      onAt(row, now) ||
      !rows.some(
        (r) =>
          !isLegacyMachineId(r.machineId) &&
          r.channel === row.channel &&
          (host(row) === null || host(r) === host(row)),
      ),
  );
}

/** The machines of an account, the ones on now first, then most recently seen. */
export function knownMachines(rows: readonly Row[], now: number): KnownMachine[] {
  const kept = currentRows(rows, now);
  const names = namesOfMachines(kept);
  const all = kept.map((r): KnownMachine => ({
    id: r.machineId,
    channel: r.channel,
    name: names.byId[r.machineId]!,
    host: r.name,
    runnerVersion: r.runnerVersion,
    firstSeenAt: r.firstSeenAt.toISOString(),
    lastSeenAt: r.lastSeenAt.toISOString(),
    online: onAt(r, now),
    legacy: isLegacyMachineId(r.machineId),
    cpus: r.info?.cpus ?? null,
    memTotalMb: r.info?.memTotalMb ?? null,
    platform: r.info?.platform ?? null,
    load1: r.info?.load1 ?? null,
    memAvailableMb: r.info?.memAvailableMb ?? null,
    diskFreeMb: r.info?.diskFreeMb ?? null,
    ...(r.info?.gpus ? { gpus: r.info.gpus.map((gpu) => gpu.name) } : {}),
  }));
  return all.sort(
    (a, b) =>
      Number(b.online) - Number(a.online) || Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt),
  );
}

/**
 * Which of an account's computers the full report came from: the id in it,
 * when its runner sends one. Without, the computer's host name; two of one
 * name are told apart by who spoke last, which is whose report it is.
 */
export function mainMachine(
  known: readonly KnownMachine[],
  reported: { hostname: string | null; id?: string | null },
): KnownMachine | null {
  const byId = reported.id ? known.find((m) => m.id === reported.id) : undefined;
  if (byId) return byId;
  const same = known.filter((m) => m.host !== null && m.host === reported.hostname);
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
