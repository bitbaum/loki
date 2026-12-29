/**
 * Cross-device capacity awareness and proactive task-offloading advice
 * (PRD compute-continuity R915, R916, R933). Pure and tested: given live
 * readings of every machine on the account (laptops, always-on Hetzner servers,
 * Loki Cloud), detects when one machine is running low on capacity and picks
 * the healthiest available device in the person's possession to take work.
 */
import { MACHINE_THRESHOLDS as T } from "@/config/machine-thresholds";

export type CapacityPressureKind = "memory" | "load" | "disk" | "slots";

export type OffloadMachine = {
  /** Stable identifier: machine UUID for owned computers/servers, or "cloud". */
  id: string;
  /** Target machineId for addressed commands; null for Loki Cloud or legacy runners. */
  machineId: string | null;
  channel: "cloud" | "local";
  name: string;
  online: boolean;
  /** True for always-on owned servers (e.g. Hetzner boxes) and Loki Cloud. */
  server: boolean;
  alwaysOn: boolean;
  cpus: number | null;
  load1: number | null;
  memTotalMb: number | null;
  memAvailableMb: number | null;
  swapTotalMb: number | null;
  swapFreeMb: number | null;
  diskTotalMb: number | null;
  diskFreeMb: number | null;
  workingSessions: number;
  workingMax: number | null;
  newSessionHold: boolean;
  readyTools: string[];
};

export type CapacityPressure = {
  kind: CapacityPressureKind;
  severity: "bad" | "warn";
  detail: string;
};

export type OffloadTarget = {
  id: string;
  machineId: string | null;
  channel: "cloud" | "local";
  name: string;
  server: boolean;
  alwaysOn: boolean;
  freeMemGb: number | null;
  readyTools: string[];
  reason: string;
};

export type OffloadAdvice = {
  fromId: string;
  fromName: string;
  pressure: CapacityPressure;
  target: OffloadTarget;
  /** Plain-English sentence naming what is tight and where work can move. */
  summary: string;
  /** Ranked alternatives after the top target. */
  alternatives: OffloadTarget[];
};

const MB = 1024 ** 2;
const GB_MB = 1024;

function formatGb(mb: number): string {
  const gb = mb / GB_MB;
  return gb >= 10 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`;
}

/** Detect whether a single online machine is currently running low on capacity. */
export function capacityPressureOf(m: OffloadMachine): CapacityPressure | null {
  if (!m.online) return null;

  // 1. Disk critically full or tight
  if (m.diskTotalMb !== null && m.diskFreeMb !== null && m.diskTotalMb > 0) {
    const used = 1 - m.diskFreeMb / m.diskTotalMb;
    const freeBytes = m.diskFreeMb * MB;
    if (used >= T.disk.badUsed || freeBytes < T.disk.badFreeBytes) {
      return {
        kind: "disk",
        severity: "bad",
        detail: `disk ${Math.round(used * 100)}% full (${formatGb(m.diskFreeMb)} free)`,
      };
    }
    if (used >= T.disk.warnUsed || freeBytes < T.disk.warnFreeBytes) {
      return {
        kind: "disk",
        severity: "warn",
        detail: `disk ${Math.round(used * 100)}% full (${formatGb(m.diskFreeMb)} free)`,
      };
    }
  }

  // 2. Low available RAM or heavy swap pressure
  if (m.memAvailableMb !== null) {
    const availBytes = m.memAvailableMb * MB;
    const memShareFree =
      m.memTotalMb && m.memTotalMb >= 4096 ? m.memAvailableMb / m.memTotalMb : null;
    if (
      availBytes < T.memory.heavyStepAvailableBytes ||
      (memShareFree !== null && memShareFree < 0.12)
    ) {
      return {
        kind: "memory",
        severity: m.memAvailableMb < 1024 ? "bad" : "warn",
        detail: `memory tight (${formatGb(m.memAvailableMb)} free)`,
      };
    }
  }
  if (m.swapTotalMb !== null && m.swapFreeMb !== null && m.swapTotalMb > 0) {
    const swapUsedShare = 1 - m.swapFreeMb / m.swapTotalMb;
    if (swapUsedShare > T.swap.highUsed) {
      return {
        kind: "memory",
        severity: "warn",
        detail: `swap ${Math.round(swapUsedShare * 100)}% used`,
      };
    }
  }

  // 3. Session slots full / new sessions held
  if (
    m.newSessionHold ||
    (m.workingMax !== null && m.workingMax > 0 && m.workingSessions >= m.workingMax)
  ) {
    return {
      kind: "slots",
      severity: "warn",
      detail:
        m.workingMax !== null
          ? `at capacity (${m.workingSessions}/${m.workingMax} active sessions)`
          : "new sessions are waiting for room",
    };
  }

  // 4. Sustained CPU overload
  if (m.load1 !== null && m.cpus !== null && m.cpus > 0) {
    const ratio = m.load1 / m.cpus;
    if (ratio >= T.load.perCore) {
      return {
        kind: "load",
        severity: ratio >= T.load.perCore * 1.5 ? "bad" : "warn",
        detail: `CPU load ${m.load1.toFixed(1)} on ${m.cpus} cores`,
      };
    }
  }

  return null;
}

/** Score a candidate target machine. Higher is better; null means ineligible. */
function scoreTarget(candidate: OffloadMachine, source: OffloadMachine): number | null {
  if (!candidate.online) return null;
  if (candidate.id === source.id) return null;
  // Never recommend moving work onto another machine that is itself under pressure.
  const peerPressure = capacityPressureOf(candidate);
  if (peerPressure) return null;

  let score = 0;
  // Prefer owned machines (other laptops + owned always-on Hetzner servers)
  // over shared Loki Cloud, with a strong boost for always-on servers.
  if (candidate.channel === "local" && candidate.server) score += 45;
  else if (candidate.channel === "local") score += 35;
  else score += 25; // Loki Cloud

  if (candidate.alwaysOn) score += 15;
  if (candidate.readyTools.length > 0) score += 20;

  if (candidate.memAvailableMb !== null) {
    score += Math.min(30, Math.round(candidate.memAvailableMb / 1024) * 2);
  }
  if (candidate.load1 !== null && candidate.cpus !== null && candidate.cpus > 0) {
    const headroom = Math.max(0, 1 - candidate.load1 / candidate.cpus);
    score += Math.round(headroom * 15);
  }
  if (candidate.workingMax !== null && candidate.workingMax > candidate.workingSessions) {
    score += Math.min(10, (candidate.workingMax - candidate.workingSessions) * 3);
  }
  return score;
}

function targetReason(t: OffloadMachine): string {
  const parts: string[] = [];
  if (t.memAvailableMb !== null) parts.push(`${formatGb(t.memAvailableMb)} free`);
  if (t.alwaysOn && t.channel === "local") parts.push("always-on server");
  else if (t.channel === "cloud") parts.push("always on");
  if (t.load1 !== null && t.cpus !== null && t.cpus > 0 && t.load1 / t.cpus < 0.5) {
    parts.push("quiet");
  }
  if (t.readyTools.length > 0)
    parts.push(`${t.readyTools.length} AI tool${t.readyTools.length === 1 ? "" : "s"} ready`);
  return parts.join(" · ") || "ready for work";
}

function toTarget(m: OffloadMachine): OffloadTarget {
  return {
    id: m.id,
    machineId: m.machineId,
    channel: m.channel,
    name: m.name,
    server: m.server,
    alwaysOn: m.alwaysOn,
    freeMemGb: m.memAvailableMb !== null ? Math.round((m.memAvailableMb / GB_MB) * 10) / 10 : null,
    readyTools: m.readyTools,
    reason: targetReason(m),
  };
}

/**
 * Recommend the best peer machine in the user's possession when `source` is
 * running low on capacity. Returns null when `source` is healthy or no healthy
 * online peer exists.
 */
export function recommendOffload(
  source: OffloadMachine,
  allMachines: readonly OffloadMachine[],
): OffloadAdvice | null {
  const pressure = capacityPressureOf(source);
  if (!pressure) return null;

  const ranked = allMachines
    .map((m) => ({ m, score: scoreTarget(m, source) }))
    .filter((entry): entry is { m: OffloadMachine; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score);

  if (ranked.length === 0) return null;
  const [best, ...rest] = ranked;
  const target = toTarget(best.m);
  return {
    fromId: source.id,
    fromName: source.name,
    pressure,
    target,
    summary: `${source.name}: ${pressure.detail}. Move work to ${target.name} (${target.reason}).`,
    alternatives: rest.slice(0, 3).map((r) => toTarget(r.m)),
  };
}

/** Compute offload recommendations across every machine on the account. */
export function offloadRecommendations(
  allMachines: readonly OffloadMachine[],
): Map<string, OffloadAdvice> {
  const map = new Map<string, OffloadAdvice>();
  for (const m of allMachines) {
    const advice = recommendOffload(m, allMachines);
    if (advice) map.set(m.id, advice);
  }
  return map;
}
