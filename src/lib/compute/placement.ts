/**
 * Which machine a job goes to, and why (redesign PRD 7.11: "Routing" and "How
 * Loki chooses"; items R12.5, R12.7).
 *
 *   1. Drop every machine that cannot do the job, is not allowed to, is not
 *      healthy (the 7.3 limits), lacks a tool it may not install, or has not
 *      reported lately.
 *   2. Of the rest: own machines, then shared ones, then rented ones.
 *   3. Within that, the one that would finish soonest: its measured power
 *      against its load now; the cheaper one on a tie.
 *   4. If none fits, the job waits, and says why for each machine.
 *
 * Pure. A reading that was not reported is never read as zero: a machine
 * that did not say how much memory is free cannot be judged to have enough,
 * and is dropped with exactly that reason. Every choice comes back with its
 * reason in plain words, for Activity.
 */
import { MACHINE_THRESHOLDS as T } from "@/config/machine-thresholds";
import {
  SIZE_CLASSES,
  SIZE_ORDER,
  type JobKind,
  type JobNeeds,
  type SizeClass,
} from "@/config/job-needs";
import { diskLevel } from "@/lib/machines/suggestions";

/** Whose machine it is, in the order work is offered to them. */
export type MachineTier = "own" | "shared" | "rented";
export const TIER_ORDER: MachineTier[] = ["own", "shared", "rented"];

/**
 * The owner's rule for tools a job needs and the machine lacks (7.11, point 6
 * and "missing software", PRD 5.13):
 *   sandbox  the default: the software comes with the job as a ready-made
 *            package, runs inside the job's locked environment, and is
 *            removed afterwards. Nothing is installed on the machine itself.
 *   cached   the same, and the package is kept for next time.
 *   machine  it may be installed on the machine itself.
 *   none     no added software: only what is already there counts.
 */
export type InstallRule = "none" | "sandbox" | "cached" | "machine";
/** What holds when the owner set no rule (PRD 5.13: "bring our software with the job"). */
export const DEFAULT_INSTALL_RULE: InstallRule = "sandbox";

export type MachineProfile = {
  id: string;
  /** Its own name: a hostname, or "Loki Cloud". */
  name: string;
  tier: MachineTier;
  /** Loki Cloud (the swap limit for sessions is the cloud's). */
  cloud: boolean;
  /** Last heartbeat and its interval, epoch ms; null when never seen. */
  heartbeatAt: number | null;
  heartbeatIntervalMs: number | null;
  /** False for a computer that may be closed; null when not known. */
  alwaysOn: boolean | null;
  chip: "x86" | "arm" | null;
  cores: number | null;
  load1: number | null;
  memoryTotalBytes: number | null;
  memoryFreeBytes: number | null;
  diskTotalBytes: number | null;
  diskFreeBytes: number | null;
  swapTotalBytes: number | null;
  swapUsedBytes: number | null;
  /** 0 when it has no GPU; null when not reported. */
  gpuMemoryBytes: number | null;
  /** Its owner is at it now; null when not reported. */
  ownerUsing: boolean | null;
  /** Tool name → installed; a tool it did not look for is absent. Null when it sent no list. */
  software: Readonly<Record<string, boolean>> | null;
  /** Null when the owner set no rule: the default holds (DEFAULT_INSTALL_RULE). */
  installs: InstallRule | null;
  /** The kinds of job its owner allows. Null: every kind on an own machine, none on another's. */
  allows: readonly JobKind[] | null;
  secretsAllowed: boolean;
  /** The benchmark and real job times as one number; null when not measured. */
  powerScore: number | null;
  /** Null when it costs nothing or the price is not known. */
  pricePerHour: number | null;
  /** Sessions or jobs it can still take against its cap; null when it has no cap. */
  freeSlots: number | null;
};

export type Placement = {
  chosen: { id: string; name: string; why: string; notes: string[] } | null;
  dropped: Array<{ id: string; name: string; reason: string }>;
  /** One line for Activity: the choice, or that the job waits, with reasons. */
  sentence: string;
};

const GB = 1024 ** 3;
const gb = (bytes: number) =>
  bytes >= 10 * GB ? `${Math.round(bytes / GB)} GB` : `${(bytes / GB).toFixed(1)} GB`;
const pct = (share: number) => `${Math.round(share * 100)}%`;
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const utcClock = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/** A machine's size from what it reports; null when it did not report enough. */
export function sizeClassOf(
  m: Pick<MachineProfile, "cores" | "memoryTotalBytes">,
): SizeClass | null {
  if (m.cores === null || m.memoryTotalBytes === null) return null;
  if (
    m.cores < SIZE_CLASSES.smallBelowCores ||
    m.memoryTotalBytes < SIZE_CLASSES.smallBelowMemoryBytes
  )
    return "small";
  if (
    m.cores >= SIZE_CLASSES.largeFromCores &&
    m.memoryTotalBytes >= SIZE_CLASSES.largeFromMemoryBytes
  )
    return "large";
  return "medium";
}

/** Why this machine cannot take the job, or null when it can. The first reason that applies. */
function dropReason(
  needs: JobNeeds,
  m: MachineProfile,
  now: number,
  at: (ms: number) => string,
): string | null {
  if (m.heartbeatAt === null) return "it has never reported";
  if (
    m.heartbeatIntervalMs !== null &&
    now - m.heartbeatAt > T.staleHeartbeatIntervals * m.heartbeatIntervalMs
  )
    return `it has not reported since ${at(m.heartbeatAt)}`;

  const allowed = m.allows ? m.allows.includes(needs.kind) : m.tier === "own";
  if (!allowed) return "its owner does not allow this kind of job there";
  if (needs.secrets && !m.secretsAllowed)
    return "the job carries secrets and they may not be sent there";
  if (m.tier !== "own" && m.ownerUsing) return "its owner is using it";
  if (m.freeSlots !== null && m.freeSlots <= 0) return "it has no free slot";

  if (needs.chip && m.chip !== needs.chip)
    return m.chip
      ? `the job needs an ${needs.chip} chip and it has ${m.chip}`
      : "it did not report its chip type";
  if (needs.gpuMemoryBytes !== null) {
    if (m.gpuMemoryBytes === null) return "it did not report whether it has a GPU";
    if (m.gpuMemoryBytes === 0) return "it has no GPU";
    if (m.gpuMemoryBytes < needs.gpuMemoryBytes)
      return `the job needs ${gb(needs.gpuMemoryBytes)} of GPU memory and it has ${gb(m.gpuMemoryBytes)}`;
  }

  const size = sizeClassOf(m);
  if (size === null) return "it did not report its cores and memory";
  if (SIZE_ORDER.indexOf(size) < SIZE_ORDER.indexOf(needs.minSize))
    return `it is too small for this job (${m.cores} cores, ${gb(m.memoryTotalBytes!)} of memory)`;

  if (m.memoryFreeBytes === null) return "it did not report its free memory";
  if (m.memoryFreeBytes < needs.memoryBytes)
    return `${gb(m.memoryFreeBytes)} of memory free, the job needs ${gb(needs.memoryBytes)}`;

  const disk = diskLevel(m);
  if (disk.level === "not-reported" || m.diskFreeBytes === null)
    return "it did not report its disk";
  if (disk.level === "bad")
    return `its disk is ${pct(disk.used!)} full, ${gb(m.diskFreeBytes)} free`;
  if (m.diskFreeBytes < needs.diskBytes)
    return `${gb(m.diskFreeBytes)} of disk free, the job needs ${gb(needs.diskBytes)}`;

  if (
    needs.kind === "coding-session" &&
    m.cloud &&
    m.swapTotalBytes !== null &&
    m.swapUsedBytes !== null &&
    m.swapTotalBytes > 0 &&
    m.swapUsedBytes / m.swapTotalBytes >= T.swap.sessionStartUsed
  )
    return `its swap is ${pct(m.swapUsedBytes / m.swapTotalBytes)} used`;

  if (m.load1 === null) return "it did not report its load";
  if (m.load1 > T.load.perCore * m.cores!) return `load ${num(m.load1)} on ${m.cores} cores`;

  if (needs.software.length > 0) {
    if (m.software === null) return "it did not report its software";
    // A tool the machine did not look for is not "not installed".
    const unreported = needs.software.filter((tool) => !(tool in m.software!));
    if (unreported.length > 0)
      return `it did not report whether ${unreported.join(" and ")} ${unreported.length === 1 ? "is" : "are"} installed`;
    const missing = needs.software.filter((tool) => !m.software![tool]);
    if (missing.length > 0 && (m.installs ?? DEFAULT_INSTALL_RULE) === "none")
      return `${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} not installed there and no software may be added`;
  }
  return null;
}

/** What is close to a limit on a machine that was still chosen. */
function notesFor(needs: JobNeeds, m: MachineProfile): string[] {
  const notes: string[] = [];
  const missing = needs.software.filter((tool) => !m.software?.[tool]);
  if (missing.length > 0) {
    const rule = m.installs ?? DEFAULT_INSTALL_RULE;
    notes.push(
      `${missing.join(" and ")} ${
        rule === "machine"
          ? "will be installed on it first"
          : rule === "cached"
            ? "will be brought with the job and kept for next time"
            : "will be brought with the job and removed afterwards"
      }`,
    );
  }
  const disk = diskLevel(m);
  if (disk.level === "warn" && disk.used !== null)
    notes.push(`disk ${pct(disk.used)} full, close to the limit`);
  if (m.swapTotalBytes && m.swapUsedBytes !== null) {
    const used = m.swapUsedBytes / m.swapTotalBytes;
    if (used >= T.swap.sessionStartUsed) notes.push(`swap ${pct(used)} used`);
  }
  if (needs.longRunning && m.alwaysOn === false)
    notes.push("it can be closed, and the job is a long one");
  return notes;
}

/**
 * How soon it would finish, as a number to compare: measured power against
 * the share of its cores that is free now. Without a power score the cores
 * stand in, so a measured machine is never compared with an unmeasured one
 * on different scales (see `placeJob`).
 */
function speedNow(m: MachineProfile, usePower: boolean): number {
  const cores = m.cores ?? 1;
  const freeShare = Math.max(0.05, 1 - (m.load1 ?? 0) / cores);
  return (usePower ? (m.powerScore ?? 0) : cores) * freeShare;
}

export function placeJob(
  needs: JobNeeds,
  machines: readonly MachineProfile[],
  now: number,
  /** How a time of day is written for the reader; UTC when none is given. */
  at: (ms: number) => string = utcClock,
): Placement {
  const dropped: Placement["dropped"] = [];
  const fit: MachineProfile[] = [];
  for (const m of machines) {
    const reason = dropReason(needs, m, now, at);
    if (reason) dropped.push({ id: m.id, name: m.name, reason });
    else fit.push(m);
  }
  const not = dropped.map((d) => `Not ${d.name}: ${d.reason}.`).join(" ");

  if (fit.length === 0) {
    return {
      chosen: null,
      dropped,
      sentence:
        machines.length === 0
          ? "Waiting for a machine: none is connected."
          : `Waiting for a machine with room. ${not}`,
    };
  }

  // Power scores are compared only when every candidate has one.
  const usePower = fit.every((m) => m.powerScore !== null);
  const ranked = [...fit].sort(
    (a, b) =>
      TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) ||
      speedNow(b, usePower) - speedNow(a, usePower) ||
      (a.pricePerHour ?? 0) - (b.pricePerHour ?? 0) ||
      a.name.localeCompare(b.name),
  );
  const m = ranked[0]!;
  const tools = needs.software.filter((tool) => m.software?.[tool]);
  const why = [
    `${m.cores} cores at load ${num(m.load1!)}`,
    `${gb(m.memoryFreeBytes!)} of memory free`,
    tools.length > 0 ? `has ${tools.join(", ")}` : null,
    m.tier === "own" ? null : m.tier === "shared" ? "shared with you" : "rented",
    ranked.length > 1
      ? usePower
        ? "the fastest of those that fit, by measured power and load"
        : "the most free cores of those that fit (power not measured on all of them)"
      : null,
  ]
    .filter(Boolean)
    .join("; ");
  const notes = notesFor(needs, m);
  return {
    chosen: { id: m.id, name: m.name, why, notes },
    dropped,
    sentence: [
      `${m.name}: ${why}.`,
      notes.length > 0 ? `Noted: ${notes.join("; ")}.` : null,
      not || null,
    ]
      .filter(Boolean)
      .join(" "),
  };
}
