/**
 * What a machine is, measured by its own runner and sent with each heartbeat
 * (desktop/src/main/pusher.ts → /api/control/runtime-state →
 * runtime_snapshots.machine). Read by the Machines page.
 */
import {
  sanitizeStoppedLanes,
  sanitizeWarnedLanes,
  type StoppedLane,
  type WarnedLane,
} from "@/lib/agent-execution/box-watch";
import { sanitizeSessionEnds, type SessionEnd } from "@/lib/session-end";
import type { ProductSwap } from "@/lib/product-swap";
import { sanitizeHealCheck, type HealCheck } from "@/lib/heal-check";
import { sanitizeRemedy, type MemoryRemedy } from "@/lib/agent-execution/memory-remedy";
import { parseLaneHold, type LaneHold } from "@/lib/execution-status";
import type { CapacitySnapshot } from "@/lib/capacity/schema";
import { sanitizeSoftware, type MachineSoftware } from "@/lib/machines/software";
import { sanitizeSecurityPosture, type MachineSecurityPosture } from "@/lib/machines/security";
import { sanitizeCleanupRecord, type CleanupRecord } from "@/lib/machines/cleanup-record";
import {
  sanitizeBattery,
  sanitizeProfile,
  type BatteryNow,
  type MachineProfile,
} from "@/lib/machines/profile";
import { sanitizeStrain, type Strain } from "@/lib/machines/strain";
import { sanitizeForgotten, type Forgotten } from "@/lib/machines/forgotten";
import { sanitizeCensus, type SessionCensus } from "@/lib/agents/session-census";
import type { PaneRecord } from "@/db/schema/runtime-snapshots";
import { sanitizeScreenCapability, type ScreenCapability } from "@/lib/remote-capability";

export type MachineGpu = {
  name: string;
  memoryMb: number | null;
  /** Used video memory; absent when the runner did not report it. Never treated as zero. */
  memoryUsedMb?: number | null;
};

export type RunnerLimits = {
  workingMax: number;
  liveMax: number;
  minAvailableMb: number;
  boxMemoryMb: number;
  agentDetectSeconds: number;
  providerProbeSeconds: number;
  injectPickupSeconds: number;
};

/** One project copy on a machine's disk, as its runner read it. */
export type KeptWorktree = {
  folder: string;
  /** The folder above it: the project, or "<project>-<run>". */
  dir: string;
  branch?: string;
  /** Its last commit: "a1b2c3d fix: …". */
  commit?: string;
  changedAt: string;
};

function sanitizeWorktrees(raw: unknown[]): KeptWorktree[] {
  return raw.slice(0, 60).flatMap((entry) => {
    const w = entry as Record<string, unknown> | null;
    if (
      !w ||
      typeof w.folder !== "string" ||
      typeof w.dir !== "string" ||
      !w.folder.startsWith("/") ||
      w.folder.length > 400 ||
      typeof w.changedAt !== "string" ||
      !Number.isFinite(Date.parse(w.changedAt))
    ) {
      return [];
    }
    return [
      {
        folder: w.folder,
        dir: w.dir.slice(0, 160),
        ...(typeof w.branch === "string" && w.branch ? { branch: w.branch.slice(0, 200) } : {}),
        ...(typeof w.commit === "string" && w.commit ? { commit: w.commit.slice(0, 160) } : {}),
        changedAt: w.changedAt,
      },
    ];
  });
}

export type TopProcess = {
  /** Executable basename only (`ps -o comm`) — never command-line arguments or secrets. */
  name: string;
  cpuPct: number;
  memMb: number;
};

export type OsUpdate = {
  ready: true;
  builtAt?: string;
  changeCount?: number;
};

export type MachineInfo = {
  /** The machine's own name, as the person knows it ("g-latitudee7470"). */
  hostname: string;
  platform: string;
  cpus: number;
  /** One-minute load average; null where the OS has none (Windows). */
  load1: number | null;
  memTotalMb: number;
  memAvailableMb: number;
  gpus: MachineGpu[];
  /** What it is made of, read once (lib/machines/profile). Absent from an
   *  older runner, and from one that could read nothing. */
  profile?: MachineProfile;
  /** The battery now; absent on a machine without one. */
  battery?: BatteryNow;
  /** What uses its memory and how often it ran short. Absent from a runner
   *  that does not watch. */
  strain?: Strain;
  /** Programs a stopped job left running, that nothing uses (R958). Absent: none. */
  forgotten?: Forgotten;
  /**
   * The disk that holds the machine's home folder, and its swap, as the
   * runner measured them (redesign PRD 7.3.1). Absent from a runner that does
   * not send them: that reads "not reported", never zero.
   */
  diskTotalMb?: number;
  diskFreeMb?: number;
  swapTotalMb?: number;
  swapFreeMb?: number;
  /**
   * Sessions the runner stopped itself in the last day because their box
   * froze or held too much memory (lib/agent-execution/box-watch). Absent
   * from a runner that does not watch its boxes.
   */
  stopped?: StoppedLane[];
  /** The project copies on its disk, newest first. */
  worktrees?: KeptWorktree[];
  /** Sessions a pending runner update is waiting for (the drain names them). */
  restartWaiting?: string[];
  /**
   * Every session this runner ended in the last two weeks, with the reason
   * (lib/session-end). Absent from a runner that does not record ends.
   */
  ended?: SessionEnd[];
  /**
   * Sessions the runner warned about because they were near or over the
   * memory a session may have, without stopping them.
   */
  warned?: WarnedLane[];
  /**
   * The tools a job can need that are installed here, with the time the
   * runner looked (lib/machines/software). Absent from a runner that does not
   * look: "not reported".
   */
  software?: MachineSoftware;
  /**
   * Every AI tool session on the machine, as the tools themselves and the
   * running processes say (lib/agents/session-census). Absent from a runner
   * that does not report it yet.
   */
  sessions?: SessionCensus;
  /**
   * Whether this machine can share its screen: an active graphical session
   * and portal access. Absent when the runner does not say.
   */
  screen?: ScreenCapability;
  /** Heavy work that takes turns on this machine (the laptop's check slot,
   *  ~/forge-verify.lock): what runs now and what waits, oldest first. Absent
   *  where the machine has no such queue. */
  work?: MachineWork;
  runnerLimits?: RunnerLimits;
  /** The last cleanup a person asked for (R74); null: none yet. Absent from a
   *  runner that cannot clean up. */
  lastCleanup?: CleanupRecord | null;
  /** Loki's session containers there; absent where it uses none. */
  containers?: { running: number; stopped: number };
  /** Why a new session would wait here now; null: it would start. Absent from
   *  a machine that holds none back, or does not say. */
  newSessionHold?: LaneHold | null;
  /** What the runner last did itself to free memory (R76). */
  memoryRemedy?: MemoryRemedy;
  /** Whether a stopped test session came back, after the last deploy (R136). */
  healCheck?: HealCheck;
  /** Swap held by each product on this machine (R111). Absent: not reported. */
  productSwap?: ProductSwap[];
  /** What it can take on now (lib/capacity). Absent: unknown. Added by the
   *  heartbeat route from its own `capacity` field, never read from here. */
  capacity?: CapacitySnapshot;
  /** Open Loki terminal tabs on this specific machine (R914). */
  openTabs?: string[];
  /** Live PTY pane topology on this specific machine (R914). */
  panes?: PaneRecord[];
  /** Active (non-EXITED) Zellij sessions running on this machine, so Loki can
   *  attach straight to a session started in Kitty or over SSH. */
  zellijSessions?: string[];
  /** Top running apps / processes by memory (`ps -o comm,%cpu,rss`), no args. */
  topProcesses?: TopProcess[];
  /** Runner role: "server" for an always-on user server, "desktop" otherwise. */
  role?: "server" | "desktop";
  /** Pending OS update (e.g. Tlonix `/var/lib/tlonix/update/pending.json`). */
  osUpdate?: OsUpdate;
  /** Security posture checks measured locally without root or secrets. */
  security?: MachineSecurityPosture;
};

/** One job in a machine's queue: its label as the queue wrote it
 *  ("loki#1795@dd72247ad10e", "record:solon@f6c25cc66123") and since when. */
export type WorkItem = { label: string; since: string };
export type MachineWork = { running: WorkItem | null; waiting: WorkItem[] };

const LABEL = /^[A-Za-z0-9._:-]{1,60}(#\d{1,7})?@[0-9a-f]{6,40}$/;

function workItem(raw: unknown): WorkItem | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r.label !== "string" || !LABEL.test(r.label)) return null;
  const since = typeof r.since === "string" && !Number.isNaN(Date.parse(r.since)) ? r.since : null;
  return since ? { label: r.label, since } : null;
}

function sanitizeWork(raw: unknown): MachineWork | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const waiting = Array.isArray(r.waiting)
    ? r.waiting
        .slice(0, 40)
        .map(workItem)
        .filter((w): w is WorkItem => w !== null)
    : [];
  return { running: workItem(r.running), waiting };
}

function sanitizeRunnerLimits(raw: unknown): RunnerLimits | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const values = raw as Record<string, unknown>;
  const keys: (keyof RunnerLimits)[] = [
    "workingMax",
    "liveMax",
    "minAvailableMb",
    "boxMemoryMb",
    "agentDetectSeconds",
    "providerProbeSeconds",
    "injectPickupSeconds",
  ];
  if (keys.some((key) => num(values[key], 1e9) === null)) return undefined;
  return Object.fromEntries(keys.map((key) => [key, values[key]])) as RunnerLimits;
}

/** A queue label in a person's words: "Check before merging loki #1795",
 *  "A session checking solon". */
export function workLabel(label: string): string {
  const [what] = label.split("@");
  if (what.startsWith("record:")) return `A session checking ${what.slice(7)}`;
  const [repo, pr] = what.split("#");
  return pr ? `Check before merging ${repo} #${pr}` : `Checking ${repo}`;
}

function sanitizeContainers(raw: unknown): { running: number; stopped: number } | undefined {
  const r = raw as Record<string, unknown> | null | undefined;
  const running = num(r?.running, 1e5);
  const stopped = num(r?.stopped, 1e5);
  return running === null || stopped === null ? undefined : { running, stopped };
}

/** How busy a machine is, from its load against its cores: one word and the
 *  numbers it comes from ("Very busy · load 20 on 4 cores"). */
export function busyLine(m: Pick<MachineInfo, "load1" | "cpus">): string | null {
  if (m.load1 === null || !m.cpus) return null;
  const ratio = m.load1 / m.cpus;
  const word = ratio < 0.5 ? "Quiet" : ratio < 1 ? "Busy" : ratio < 2 ? "Very busy" : "Overloaded";
  return `${word} · load ${Math.round(m.load1)} on ${m.cpus} cores`;
}

const num = (v: unknown, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null;

/** A total and what is free of it: kept together or not at all. */
function pair<A extends string, B extends string>(
  total: number | null,
  free: number | null,
  totalKey: A,
  freeKey: B,
): Partial<Record<A | B, number>> {
  if (total === null || free === null) return {};
  return { [totalKey]: total, [freeKey]: Math.min(free, total) } as Partial<Record<A | B, number>>;
}

function sanitizeOsUpdate(raw: unknown): OsUpdate | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (r.ready !== true) return undefined;
  const builtAt =
    typeof r.builtAt === "string" && Number.isFinite(Date.parse(r.builtAt))
      ? r.builtAt.slice(0, 40)
      : undefined;
  const changeCount = num(r.changeCount, 10_000) ?? undefined;
  return {
    ready: true,
    ...(builtAt ? { builtAt } : {}),
    ...(changeCount !== undefined ? { changeCount } : {}),
  };
}

/** What a runner sent, kept only where it is well-formed; null when unusable. */
export function sanitizeMachineInfo(raw: unknown): MachineInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const hostname = typeof r.hostname === "string" ? r.hostname.slice(0, 80) : "";
  const cpus = num(r.cpus, 4096);
  const memTotalMb = num(r.memTotalMb, 1e8);
  const memAvailableMb = num(r.memAvailableMb, 1e8);
  if (!hostname || cpus === null || memTotalMb === null || memAvailableMb === null) return null;
  const software = sanitizeSoftware(r.software);
  const sessions = sanitizeCensus(r.sessions);
  const profile = sanitizeProfile(r.profile);
  const battery = sanitizeBattery(r.battery);
  const strain = sanitizeStrain(r.strain);
  const forgotten = sanitizeForgotten(r.forgotten);
  const gpus = Array.isArray(r.gpus)
    ? r.gpus
        .slice(0, 16)
        .map((g) => g as Record<string, unknown>)
        .filter((g) => typeof g?.name === "string")
        .map((g) => ({
          name: String(g.name).slice(0, 80),
          memoryMb: num(g.memoryMb, 1e7),
          memoryUsedMb: num(g.memoryUsedMb, 1e7),
        }))
    : [];
  return {
    hostname,
    platform: typeof r.platform === "string" ? r.platform.slice(0, 20) : "",
    cpus,
    load1: num(r.load1, 1e5),
    memTotalMb,
    memAvailableMb: Math.min(memAvailableMb, memTotalMb),
    gpus,
    ...(profile ? { profile } : {}),
    ...(battery ? { battery } : {}),
    ...(strain ? { strain } : {}),
    ...(forgotten ? { forgotten } : {}),
    ...pair(num(r.diskTotalMb, 1e10), num(r.diskFreeMb, 1e10), "diskTotalMb", "diskFreeMb"),
    ...pair(num(r.swapTotalMb, 1e8), num(r.swapFreeMb, 1e8), "swapTotalMb", "swapFreeMb"),
    ...(Array.isArray(r.stopped) ? { stopped: sanitizeStoppedLanes(r.stopped) } : {}),
    ...(Array.isArray(r.worktrees) ? { worktrees: sanitizeWorktrees(r.worktrees) } : {}),
    ...(Array.isArray(r.restartWaiting)
      ? {
          restartWaiting: r.restartWaiting
            .filter((n): n is string => typeof n === "string" && n.length > 0)
            .slice(0, 12)
            .map((n) => n.slice(0, 120)),
        }
      : {}),
    ...(Array.isArray(r.ended) ? { ended: sanitizeSessionEnds(r.ended) } : {}),
    ...(Array.isArray(r.warned) ? { warned: sanitizeWarnedLanes(r.warned) } : {}),
    ...(software ? { software } : {}),
    ...(sessions ? { sessions } : {}),
    ...(sanitizeScreenCapability(r.screen) ? { screen: sanitizeScreenCapability(r.screen) } : {}),
    ...(sanitizeWork(r.work) ? { work: sanitizeWork(r.work) } : {}),
    ...(sanitizeRunnerLimits(r.runnerLimits)
      ? { runnerLimits: sanitizeRunnerLimits(r.runnerLimits) }
      : {}),
    ...(r.lastCleanup !== undefined ? { lastCleanup: sanitizeCleanupRecord(r.lastCleanup) } : {}),
    ...(sanitizeContainers(r.containers) ? { containers: sanitizeContainers(r.containers) } : {}),
    ...(sanitizeHealCheck(r.healCheck) ? { healCheck: sanitizeHealCheck(r.healCheck)! } : {}),
    ...(sanitizeRemedy(r.memoryRemedy) ? { memoryRemedy: sanitizeRemedy(r.memoryRemedy)! } : {}),
    ...(r.newSessionHold !== undefined ? { newSessionHold: parseLaneHold(r.newSessionHold) } : {}),
    ...(Array.isArray(r.productSwap)
      ? {
          productSwap: r.productSwap
            .filter((row): row is ProductSwap => {
              const s = row as { unit?: unknown };
              return typeof s?.unit === "string";
            })
            .map((row) => ({
              unit: row.unit.slice(0, 80),
              swapMb:
                typeof row.swapMb === "number" && Number.isFinite(row.swapMb) ? row.swapMb : null,
              source: typeof row.source === "string" ? row.source.slice(0, 120) : "not read",
              ...(typeof row.grewMb === "number" && Number.isFinite(row.grewMb) && row.grewMb > 0
                ? { grewMb: row.grewMb }
                : {}),
            })),
        }
      : {}),
    ...(Array.isArray(r.zellijSessions)
      ? {
          zellijSessions: [
            ...new Set(
              r.zellijSessions
                .filter(
                  (name): name is string =>
                    typeof name === "string" &&
                    /^(?:(?:abduco|tmux|zellij):)?[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(name),
                )
                .slice(0, 20),
            ),
          ],
        }
      : {}),
    ...(Array.isArray(r.topProcesses)
      ? {
          topProcesses: r.topProcesses
            .filter(
              (p): p is TopProcess =>
                Boolean(p) &&
                typeof p === "object" &&
                typeof (p as TopProcess).name === "string" &&
                (p as TopProcess).name.trim().length > 0 &&
                typeof (p as TopProcess).cpuPct === "number" &&
                Number.isFinite((p as TopProcess).cpuPct) &&
                typeof (p as TopProcess).memMb === "number" &&
                Number.isFinite((p as TopProcess).memMb),
            )
            .slice(0, 8)
            .map((p) => ({
              name: p.name.trim().slice(0, 48),
              cpuPct: Math.max(0, Math.min(10_000, Math.round(p.cpuPct * 10) / 10)),
              memMb: Math.max(0, Math.min(10_000_000, Math.round(p.memMb))),
            })),
        }
      : {}),
    ...(r.role === "server" || r.role === "desktop" ? { role: r.role } : {}),
    ...(sanitizeOsUpdate(r.osUpdate) ? { osUpdate: sanitizeOsUpdate(r.osUpdate) } : {}),
    ...(sanitizeSecurityPosture(r.security)
      ? { security: sanitizeSecurityPosture(r.security) }
      : {}),
  };
}

/** "8 cores · 16 GB, 9 GB free · RTX 4090 24 GB" — the card's capacity line. */
export function capacityLine(m: MachineInfo): string {
  const gb = (mb: number) => `${Math.round(mb / 1024)} GB`;
  const parts = [
    `${m.cpus} cores`,
    `${gb(m.memTotalMb)} memory, ${gb(m.memAvailableMb)} free`,
    ...m.gpus.map((g) => (g.memoryMb ? `${g.name} ${gb(g.memoryMb)}` : g.name)),
  ];
  return parts.join(" · ");
}
