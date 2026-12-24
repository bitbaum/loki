/**
 * Admission control for agent lanes on a shared builder (design: batch-1787
 * design.md §2, Tech Lead decisions 6 Dec 2026).
 *
 * Counted from what podman says is running, not from the runner's in-memory
 * tab list: on 6 Dec a closed tab left its container running (Causius needed
 * a SIGKILL) and a runner restart emptied the list while containers lived on,
 * so the cap of 5 open tabs held nothing.
 *
 * Pure: the runner reads `podman ps -a --format json` and /proc/meminfo and
 * hands the text here (desktop/src/main/lane-census.ts).
 */

import { isPersonTab } from "@/lib/home-terminal";
import { builderSlotWaitLine, type LaneHold } from "@/lib/execution-status";
import { MACHINE_THRESHOLDS } from "@/config/machine-thresholds";
import { QUIET_COMMAND_MAX_MS } from "@/lib/run-progress";

/** Lanes that may be working at once. LOKI_LANES_WORKING_MAX overrides. */
export const LANES_WORKING_MAX_DEFAULT = 2;
/** Recently active project lanes. LOKI_LANES_LIVE_MAX overrides. */
export const LANES_LIVE_MAX_DEFAULT = 3;
/** Free memory below this and nothing new starts (the heavy-step lock's rule). */
export const LANE_MIN_AVAILABLE_BYTES = MACHINE_THRESHOLDS.memory.heavyStepAvailableBytes;
export function laneMemoryLimits(env: Record<string, string | undefined> = process.env) {
  const minMb = Number(env.LOKI_LANE_MIN_MEMORY_MB);
  return {
    minAvailableBytes:
      Number.isFinite(minMb) && minMb > 0 ? minMb * 1024 ** 2 : LANE_MIN_AVAILABLE_BYTES,
  };
}
/** A container stopping longer than this is stuck: the reaper's, and a reason to wait. */
export const LANE_STUCK_STOPPING_MS = 60_000;

/** Every lane container's name starts with this (sandboxContainerName). */
export const LANE_CONTAINER_PREFIX = "fc-ws-";

/**
 * `unanswering`: the box has processes but its own lookup did not answer
 * (box-watch). It holds memory, so it counts wherever `running` does; the
 * watchdog, not the reaper, decides when it is frozen.
 */
export type LaneState = "running" | "stopping" | "exited" | "created" | "unanswering" | "other";

/** Holds a place and memory: running, or alive and not answering. */
export const laneIsLive = (l: { state: LaneState }) =>
  l.state === "running" || l.state === "unanswering";

export type LaneContainer = {
  name: string;
  id: string;
  state: LaneState;
  /** Epoch ms, or null when podman did not say. */
  startedAt: number | null;
  /** The tab it serves, from the loki.tab label (null before labels existed). */
  tab: string | null;
};

function positive(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function laneLimits(env: Record<string, string | undefined> = process.env): {
  workingMax: number;
  liveMax: number;
} {
  const workingMax = positive(env.LOKI_LANES_WORKING_MAX, LANES_WORKING_MAX_DEFAULT);
  // Live can never be below working: a working lane is a live one.
  const liveMax = Math.max(workingMax, positive(env.LOKI_LANES_LIVE_MAX, LANES_LIVE_MAX_DEFAULT));
  return { workingMax, liveMax };
}

function laneState(raw: unknown): LaneState {
  const s = String(raw ?? "").toLowerCase();
  if (s === "running" || s === "paused") return "running";
  if (s === "stopping") return "stopping";
  if (s === "exited" || s === "stopped" || s === "dead") return "exited";
  if (s === "created" || s === "configured" || s === "initialized") return "created";
  return "other";
}

function epochMs(raw: unknown): number | null {
  if (typeof raw === "number" && raw > 0) return raw < 1e12 ? raw * 1000 : raw;
  if (typeof raw === "string" && raw) {
    const t = Date.parse(raw);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

/**
 * `podman ps -a --format json` → the lane containers in it. Anything that is
 * not a lane (another prefix) is left out; unreadable text is no lanes, said
 * by the caller as "census failed", never as "zero running".
 */
export function parsePodmanPs(json: string): LaneContainer[] | null {
  let rows: unknown;
  try {
    rows = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  const lanes: LaneContainer[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const names = Array.isArray(r.Names) ? r.Names : [r.Names ?? r.Name];
    const name = String(names[0] ?? "").replace(/^\//, "");
    if (!name.startsWith(LANE_CONTAINER_PREFIX)) continue;
    const labels = (r.Labels && typeof r.Labels === "object" ? r.Labels : {}) as Record<
      string,
      unknown
    >;
    lanes.push({
      name,
      id: String(r.Id ?? r.ID ?? ""),
      state: laneState(r.State),
      startedAt: epochMs(r.StartedAt),
      // The label is the workspace id: "runner:<tab>" on a runner.
      tab:
        typeof labels["loki.tab"] === "string"
          ? (labels["loki.tab"] as string).replace(/^runner:/, "")
          : null,
    });
  }
  return lanes;
}

export type MemoryReading = {
  availableBytes: number;
  swapUsed: number;
  /** `/proc/pressure/memory` `some avg10`; omitted when the kernel has no PSI. */
  psiSomeAvg10?: number | null;
};

/** PSI `some avg10` at or above this: tasks are waiting for memory. */
export const LANE_PRESSURE_PSI_SOME_AVG10 = 10;

/** `/proc/pressure/memory` → `some avg10`, or null when it cannot be read. */
export function parseMemoryPressure(text: string): number | null {
  const m = text.match(/^some avg10=([\d.]+)/m);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/** /proc/meminfo → what the memory guard reads; null when it cannot be read. */
export function parseMeminfo(text: string): MemoryReading | null {
  const kb = (key: string) => {
    const m = text.match(new RegExp(`^${key}:\\s+(\\d+)\\s*kB`, "m"));
    return m ? Number(m[1]) * 1024 : null;
  };
  const available = kb("MemAvailable");
  const swapTotal = kb("SwapTotal");
  const swapFree = kb("SwapFree");
  if (available === null) return null;
  const swapUsed =
    swapTotal && swapFree !== null && swapTotal > 0 ? (swapTotal - swapFree) / swapTotal : 0;
  return { availableBytes: available, swapUsed };
}

/**
 * When each lane was first seen stopping. podman says a container is
 * stopping, not since when (StartedAt is when it started running), so the
 * runner keeps this between censuses: a name seen stopping keeps its first
 * sighting, a name no longer stopping is dropped.
 */
export function trackStopping(
  previous: ReadonlyMap<string, number>,
  lanes: LaneContainer[],
  now: number,
): Map<string, number> {
  const next = new Map<string, number>();
  for (const l of lanes) {
    if (l.state === "stopping") next.set(l.name, previous.get(l.name) ?? now);
  }
  return next;
}

/** The session holding the most memory, for a launch that waits for some. */
export function largestHolder(
  readings: readonly { tab: string | null; memoryBytes: number | null }[],
): LaneHold["holder"] {
  let top: LaneHold["holder"];
  for (const r of readings) {
    if (!r.tab || !r.memoryBytes || r.memoryBytes <= (top?.bytes ?? 0)) continue;
    top = { tab: r.tab, bytes: r.memoryBytes };
  }
  return top;
}

export type DiskReading = { totalBytes: number; freeBytes: number };

/** Too full to start anything: a checkout and its packages would fill it, and
 *  a full disk stops every session on the machine, not only the new one. */
export function diskIsFull(disk: DiskReading): boolean {
  const { badFreeBytes, badUsed } = MACHINE_THRESHOLDS.disk;
  return (
    disk.totalBytes > 0 &&
    (disk.freeBytes < badFreeBytes || 1 - disk.freeBytes / disk.totalBytes >= badUsed)
  );
}

export type AdmissionInput = {
  lanes: LaneContainer[] | null;
  /** trackStopping's map: when each stopping lane was first seen stopping. */
  stoppingSince: ReadonlyMap<string, number>;
  session: { lastOutputAt: (tab: string) => number | null; kept: (tab: string) => boolean };
  memory: MemoryReading | null;
  /** The disk the work folders are on; null or absent when it was not read. */
  disk?: DiskReading | null;
  now: number;
  limits?: { workingMax: number; liveMax: number };
  memoryLimits?: ReturnType<typeof laneMemoryLimits>;
};

export type AdmissionVerdict =
  | { admit: true }
  | {
      admit: false;
      /** Why, for the log and the queue's words; never shown raw to a person. */
      reason: LaneHold["reason"];
      detail: string;
      /** All places are taken: the sessions that have them. */
      holding?: string[];
    };

/**
 * May a new lane start now? Checked before the git worktree step, so a
 * request that has to wait costs nothing (design §1, cause 3).
 *
 * Count active project lanes against the caps. Stopping, exited and created
 * containers do not count, but a stuck stop holds new starts until the reaper
 * clears it. Memory and swap readings cover every container on the builder.
 */
export function admitLane(input: AdmissionInput): AdmissionVerdict {
  const { workingMax, liveMax } = input.limits ?? laneLimits();
  if (!input.lanes) {
    return { admit: false, reason: "census-failed", detail: "podman did not answer" };
  }
  const mem = input.memory;
  const memoryLimits = input.memoryLimits ?? laneMemoryLimits();
  if (mem && mem.availableBytes < memoryLimits.minAvailableBytes) {
    return {
      admit: false,
      reason: "low-memory",
      detail: `${(mem.availableBytes / 1024 ** 3).toFixed(1)} GiB available, needs ${(memoryLimits.minAvailableBytes / 1024 ** 3).toFixed(1)} GiB`,
    };
  }
  // Admission follows memory pressure and free RAM, never swap used (R134
  // 16:05): swap held cold pages of idle sites while 6.3 GiB was free.
  if (mem?.psiSomeAvg10 != null && mem.psiSomeAvg10 >= LANE_PRESSURE_PSI_SOME_AVG10) {
    return {
      admit: false,
      reason: "low-memory",
      detail: `${(mem.availableBytes / 1024 ** 3).toFixed(1)} GiB free, and running work is waiting for it`,
    };
  }
  if (input.disk && diskIsFull(input.disk)) {
    return {
      admit: false,
      reason: "low-disk",
      detail: `${(input.disk.freeBytes / 1024 ** 3).toFixed(1)} GB free`,
    };
  }
  const stuck = input.lanes.filter((l) => {
    const since = input.stoppingSince.get(l.name);
    return (
      l.state === "stopping" && since !== undefined && input.now - since > LANE_STUCK_STOPPING_MS
    );
  });
  if (stuck.length > 0) {
    return { admit: false, reason: "stuck", detail: `${stuck[0]!.name} is still stopping` };
  }
  // A place in use is not a session at work: it is kept for one that printed
  // a moment ago, or that does not answer.
  const { running, working, holding } = laneOccupancy(input.lanes, input.session, input.now);
  if (working >= workingMax) {
    return {
      admit: false,
      reason: "working-full",
      detail: `${working} of ${workingMax} in use`,
      holding: holding.working,
    };
  }
  if (running >= liveMax) {
    return {
      admit: false,
      reason: "live-full",
      detail: `${running} of ${liveMax} in use`,
      holding: holding.running,
    };
  }
  return { admit: true };
}

/** How long a lane may print nothing and still count as working. */
export const LANE_WORKING_QUIET_MS = 120_000;
/** Give recently active lanes time to sit at a prompt without losing their place. */
export const LANE_LIVE_QUIET_MS = 10 * 60_000;

/**
 * Who holds a place. A session at work holds a working one, and "at work" is
 * shown by what it printed: in the last two minutes, or in the last hour with
 * a command of its own or a heavy step still going. After that it is open,
 * not working, whatever is kept in its folder.
 *
 * A container whose last output nobody knows (a runner restart forgets its
 * sessions while their containers live on) is dated from its start. It
 * counted as printing right now for as long as it existed, so two of them
 * held both places and queued work never started. The memory reading covers
 * what such a container uses.
 */
export function laneOccupancy(
  lanes: LaneContainer[],
  session: AdmissionInput["session"],
  now: number,
): { running: number; working: number; holding: { running: string[]; working: string[] } } {
  let running = 0;
  let working = 0;
  const holding: { running: string[]; working: string[] } = { running: [], working: [] };
  const take = (place: "running" | "working", tab: string | null) => {
    if (place === "running") running += 1;
    else working += 1;
    if (tab) holding[place].push(tab);
  };
  for (const lane of lanes) {
    if (!laneIsLive(lane) || isPersonTab(lane.tab)) continue;
    // One that does not answer is the watchdog's to judge (box-watch); until
    // it has, it takes a place.
    if (lane.state === "unanswering") {
      take("running", lane.tab);
      take("working", lane.tab);
      continue;
    }
    const last = (lane.tab ? session.lastOutputAt(lane.tab) : null) ?? lane.startedAt;
    if (last === null) {
      take("running", lane.tab);
      continue;
    }
    const quiet = now - last;
    const atWork =
      lane.tab !== null &&
      quiet >= LANE_WORKING_QUIET_MS &&
      quiet < QUIET_COMMAND_MAX_MS &&
      session.kept(lane.tab);
    if (atWork || quiet < LANE_LIVE_QUIET_MS) take("running", lane.tab);
    if (atWork || quiet < LANE_WORKING_QUIET_MS) take("working", lane.tab);
  }
  return { running, working, holding };
}

/** Human-readable description of a hold. */
export function laneRefusal(verdict: Extract<AdmissionVerdict, { admit: false }>): string {
  return builderSlotWaitLine(verdict);
}

/** A running container older than this with no session behind it is an orphan. */
export const LANE_ORPHAN_AFTER_MS = 5 * 60_000;

export type ReconcileAction =
  | { kind: "close"; name: string; why: "stuck-stopping" | "exited" | "orphan" }
  | { kind: "forget-tab"; tab: string; why: "no-container" };

/**
 * What the minute's reconcile would do (design §4, the table): podman's
 * containers against the runner's own sessions. Log-only at first
 * (LOKI_LANE_REAPER=log, the default); the runner acts only on "act".
 *
 * - stopping for over a minute, or exited and still listed: finish closing it;
 * - running, no session for its tab, older than five minutes: an orphan
 *   (a runner restart forgets its sessions while containers live on);
 * - a session the runner holds with no container under it: forget the tab.
 */
export function reconcileLanes(input: {
  lanes: LaneContainer[];
  /** Tabs the runner holds a live session for. */
  sessionTabs: readonly string[];
  stoppingSince: ReadonlyMap<string, number>;
  now: number;
}): ReconcileAction[] {
  const actions: ReconcileAction[] = [];
  const held = new Set(input.sessionTabs.map((t) => t.toLowerCase()));
  const containerTabs = new Set<string>();
  for (const l of input.lanes) {
    if (l.tab && (laneIsLive(l) || l.state === "created")) {
      containerTabs.add(l.tab.toLowerCase());
    }
    if (l.state === "stopping") {
      const since = input.stoppingSince.get(l.name);
      if (since !== undefined && input.now - since > LANE_STUCK_STOPPING_MS) {
        actions.push({ kind: "close", name: l.name, why: "stuck-stopping" });
      }
    } else if (l.state === "exited") {
      actions.push({ kind: "close", name: l.name, why: "exited" });
    } else if (
      l.state === "running" &&
      l.tab &&
      !held.has(l.tab.toLowerCase()) &&
      l.startedAt !== null &&
      input.now - l.startedAt > LANE_ORPHAN_AFTER_MS
    ) {
      actions.push({ kind: "close", name: l.name, why: "orphan" });
    }
  }
  for (const tab of input.sessionTabs) {
    if (!containerTabs.has(tab.toLowerCase())) {
      actions.push({ kind: "forget-tab", tab, why: "no-container" });
    }
  }
  return actions;
}
