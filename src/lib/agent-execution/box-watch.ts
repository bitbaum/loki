/**
 * The watchdog for a box that has frozen (redesign PRD 0A.2 and 0A.3, items
 * R0.5 and R0.6; written after 10 Dec 2026).
 *
 * That day one lane's box ran a typecheck with a 4 GB heap. Every box and the
 * runner share one cgroup with a soft limit below its hard one, so the kernel
 * slowed the whole group down instead of stopping the box: nothing printed
 * for an hour, `podman ps` and `runsc kill` never answered, and Loki kept the
 * tab open, so a refresh attached to the same frozen box. The lane census
 * (lane-admission) could not see it either: it asked `podman ps`, which hung
 * on the one frozen container and so said nothing about any of them.
 *
 * Three rules, each a function of what the runner measured:
 *   - a box whose processes are alive, whose own lookup has not answered for
 *     three minutes and whose screen printed nothing in that time is frozen;
 *   - a box that holds more memory than one box may have is stopped, so a
 *     heavy step ends with a clear reason instead of freezing its neighbours;
 *   - when the runner's whole group sits at its limit and is stalled, the
 *     largest box is stopped.
 *
 * Pure: no clock, no /proc, no podman. desktop/src/main/box-watch.ts reads
 * and acts; scripts/test/box-watch.ts pins every case.
 */
import { LANE_CONTAINER_PREFIX, type LaneContainer, type LaneState } from "./lane-admission";

/** A lookup that has not answered for this long, on a silent box, is frozen. */
export const BOX_UNANSWERED_MS = 3 * 60_000;
/** A box over its memory cap for this long is stopped. */
export const BOX_OVER_CAP_MS = 30_000;
/** The runner's group at its limit and stalled for this long: the largest box goes. */
export const BOX_GROUP_PINNED_MS = 60_000;
/** Memory that cannot be given back, as a share of the limit, that counts as "at it". */
export const BOX_GROUP_PINNED_SHARE = 0.9;
/** Share of the last ten seconds in which every task in the group waited for memory. */
export const BOX_GROUP_STALLED_PERCENT = 30;
/** Without a stall reading, only this share of the limit counts as pinned. */
export const BOX_GROUP_PINNED_SHARE_UNMEASURED = 0.97;
/**
 * What one box may hold. A typecheck of this repository needs a 3 GB heap
 * (.loki/lane-rules.md); with the AI tool beside it and the sandbox's own
 * share that is a little over 4 GB, so 4 GB would stop honest work.
 */
export const BOX_MEMORY_MAX_DEFAULT_BYTES = 4.5 * 1024 ** 3;

export type BoxWatchMode = "act" | "log" | "off";

/**
 * act (the default) stops a frozen box; log only says what it would do; off
 * stops the watch. The default acts because the failure it answers is silent:
 * on 10 Dec nobody was told for an hour, and stopping a box loses no work
 * (the folder and the conversation stay; resume starts a fresh box).
 */
export function boxWatchMode(env: Record<string, string | undefined> = process.env): BoxWatchMode {
  const raw = (env.LOKI_BOX_WATCHDOG ?? "").trim().toLowerCase();
  return raw === "log" || raw === "off" ? raw : "act";
}

/** "4g", "4608m", "4.5g" or bytes → bytes; null when it is not a size. */
export function parseMemorySize(raw: string | undefined): number | null {
  const m = (raw ?? "")
    .trim()
    .toLowerCase()
    .match(/^(\d+(?:\.\d+)?)\s*([kmgt]?)i?b?$/);
  if (!m) return null;
  const unit = { "": 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3, t: 1024 ** 4 }[m[2] ?? ""] ?? 1;
  const bytes = Math.round(Number(m[1]) * unit);
  return bytes > 0 ? bytes : null;
}

/** The most memory one box may hold before it is stopped. */
export function boxMemoryCapBytes(env: Record<string, string | undefined> = process.env): number {
  return parseMemorySize(env.LOKI_BOX_MEMORY_MAX) ?? BOX_MEMORY_MAX_DEFAULT_BYTES;
}

// ── Which boxes are alive, read from the process table ────────────────────

export type ProcRow = {
  pid: number;
  ppid: number;
  args: string[];
  /** When the process started, in the kernel's ticks since boot; 0 when unknown. */
  started?: number;
};

export type BoxProcesses = {
  /** The container's name (`fc-ws-<tab hash>-<suffix>`). */
  name: string;
  /** The container's id, when the monitor's arguments carry it. */
  id: string | null;
  /** Every process of the box: its monitor, its sandbox, and their children. */
  pids: number[];
  /** When its monitor started (ProcRow.started), to tell a tab's newest box. */
  started: number;
};

const base = (p: string | undefined) => (p ?? "").split("/").pop() ?? "";

/**
 * The lane boxes that have processes now. Each container has a monitor
 * (conmon) started with `-n <name> -c <id>`; the sandbox's own processes
 * carry the id in their arguments, and everything they started belongs to
 * the box too. No podman call: a frozen box cannot hold this up.
 */
export function boxesFromProcesses(rows: readonly ProcRow[]): BoxProcesses[] {
  const children = new Map<number, number[]>();
  for (const r of rows) {
    const list = children.get(r.ppid);
    if (list) list.push(r.pid);
    else children.set(r.ppid, [r.pid]);
  }
  const boxes: BoxProcesses[] = [];
  for (const r of rows) {
    if (base(r.args[0]) !== "conmon") continue;
    const arg = (flag: string) => {
      const i = r.args.indexOf(flag);
      return i >= 0 ? (r.args[i + 1] ?? null) : null;
    };
    const name = arg("-n") ?? arg("--name");
    if (!name || !name.startsWith(LANE_CONTAINER_PREFIX)) continue;
    const id = arg("-c") ?? arg("--cid");
    const pids = new Set<number>([r.pid]);
    const queue = [r.pid];
    if (id && id.length >= 12) {
      for (const other of rows) {
        if (other.pid !== r.pid && other.args.some((a) => a.includes(id))) {
          pids.add(other.pid);
          queue.push(other.pid);
        }
      }
    }
    while (queue.length > 0) {
      for (const child of children.get(queue.pop()!) ?? []) {
        if (!pids.has(child)) {
          pids.add(child);
          queue.push(child);
        }
      }
    }
    boxes.push({ name, id, pids: [...pids].sort((a, b) => a - b), started: r.started ?? 0 });
  }
  return boxes;
}

/**
 * The lane containers podman's own store lists (its `containers.json`), for
 * the ones that have exited and so have no process. A file read, not a
 * podman call. Null when the text is not that file.
 */
export function laneNamesFromStore(json: string): string[] | null {
  let rows: unknown;
  try {
    rows = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  const names: string[] = [];
  for (const row of rows) {
    const list = (row as { names?: unknown } | null)?.names;
    if (!Array.isArray(list)) continue;
    for (const n of list) {
      if (typeof n === "string" && n.startsWith(LANE_CONTAINER_PREFIX)) names.push(n);
    }
  }
  return names;
}

// ── One lookup per container ──────────────────────────────────────────────

/** What `podman inspect <name>` is asked for: one line, fields split by "|". */
export const BOX_LOOKUP_FORMAT =
  '{{.State.Status}}|{{json .State.StartedAt}}|{{index .Config.Labels "loki.tab"}}|{{.Id}}';

export type BoxLookup =
  /** podman answered with the container's state. */
  | { kind: "answered"; stdout: string }
  /** podman answered that it knows no such container. */
  | { kind: "unknown" }
  /** podman did not answer in time. */
  | { kind: "silent" };

function stateOf(raw: string): LaneState {
  const s = raw.toLowerCase();
  if (s === "running" || s === "paused") return "running";
  if (s === "stopping") return "stopping";
  if (s === "exited" || s === "stopped" || s === "dead") return "exited";
  if (s === "created" || s === "configured" || s === "initialized") return "created";
  return "other";
}

/**
 * One container's census line from its own lookup.
 *
 * A lookup that does not answer while the box has processes is `unanswering`:
 * it holds memory and counts as live, and the watchdog decides when it is
 * frozen. A container podman does not know whose processes are still there is
 * counted as running (its memory is not free); one with neither is gone.
 */
export function laneFromLookup(input: {
  name: string;
  lookup: BoxLookup;
  /** The box has processes now. */
  alive: boolean;
  /** The tab whose name hashes to this container, when the runner holds it. */
  sessionTab: string | null;
}): LaneContainer | null {
  const { name, lookup, alive, sessionTab } = input;
  if (lookup.kind === "answered") {
    const [status = "", started = "", label = "", id = ""] = lookup.stdout.trim().split("|");
    const startedAt = Date.parse(started.replace(/^"|"$/g, ""));
    const tab = label && label !== "<no value>" ? label.replace(/^runner:/, "") : sessionTab;
    return {
      name,
      id,
      state: stateOf(status),
      // A zero time ("0001-01-01…") is podman's word for "never started".
      startedAt: Number.isFinite(startedAt) && startedAt > 0 ? startedAt : null,
      tab,
    };
  }
  if (!alive) return lookup.kind === "silent" ? unanswering(name, sessionTab) : null;
  return lookup.kind === "silent"
    ? unanswering(name, sessionTab)
    : { name, id: "", state: "running", startedAt: null, tab: sessionTab };
}

function unanswering(name: string, tab: string | null): LaneContainer {
  return { name, id: "", state: "unanswering", startedAt: null, tab };
}

// ── The decision ──────────────────────────────────────────────────────────

export type BoxReading = {
  name: string;
  tab: string | null;
  /** The box has processes now. */
  alive: boolean;
  /** Its own lookup answered this pass. */
  answered: boolean;
  /** What it holds, in bytes; null when it could not be measured. */
  memoryBytes: number | null;
  /** When its screen last printed (epoch ms); null when never or unknown. */
  lastOutputAt: number | null;
};

/** The runner's own cgroup, as read this pass. Null fields were not readable. */
export type GroupReading = {
  /** The lower of the soft and the hard limit, in bytes. */
  limitBytes: number | null;
  /** Memory that cannot be handed back without swapping (anon + shmem). */
  heldBytes: number | null;
  /** Percent of the last ten seconds every task waited for memory. */
  stalledPercent: number | null;
};

export type BoxStopWhy = "not-answering" | "over-memory" | "builder-at-limit";

export type BoxStop = {
  name: string;
  tab: string | null;
  why: BoxStopWhy;
  /** For the log line: the numbers the rule saw. */
  detail: string;
};

export type BoxWatchMemory = {
  /** When each box was first seen not answering. */
  unansweredSince: ReadonlyMap<string, number>;
  /** When each box was first seen over its cap. */
  overCapSince: ReadonlyMap<string, number>;
  /** When the group was first seen pinned at its limit, or null. */
  groupPinnedSince: number | null;
};

export const BOX_WATCH_START: BoxWatchMemory = {
  unansweredSince: new Map(),
  overCapSince: new Map(),
  groupPinnedSince: null,
};

const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

/** The group holds its limit in memory it cannot give back, and is stalled. */
export function groupPinned(group: GroupReading | null): boolean {
  if (!group || group.limitBytes === null || group.heldBytes === null) return false;
  if (group.limitBytes <= 0) return false;
  const share = group.heldBytes / group.limitBytes;
  if (group.stalledPercent === null) return share >= BOX_GROUP_PINNED_SHARE_UNMEASURED;
  return share >= BOX_GROUP_PINNED_SHARE && group.stalledPercent >= BOX_GROUP_STALLED_PERCENT;
}

/**
 * One pass: which boxes to stop now, and what to remember for the next pass.
 * A box is named at most once, for the first rule it meets.
 */
export function watchBoxes(input: {
  boxes: readonly BoxReading[];
  group: GroupReading | null;
  memory: BoxWatchMemory;
  capBytes: number;
  now: number;
}): { stops: BoxStop[]; memory: BoxWatchMemory } {
  const { now, capBytes } = input;
  const unansweredSince = new Map<string, number>();
  const overCapSince = new Map<string, number>();
  const stops: BoxStop[] = [];
  const stopped = new Set<string>();

  for (const b of input.boxes) {
    if (!b.alive) continue;
    if (!b.answered) {
      const since = input.memory.unansweredSince.get(b.name) ?? now;
      unansweredSince.set(b.name, since);
      const silentFor = b.lastOutputAt === null ? Infinity : now - b.lastOutputAt;
      if (now - since >= BOX_UNANSWERED_MS && silentFor >= BOX_UNANSWERED_MS) {
        stops.push({
          name: b.name,
          tab: b.tab,
          why: "not-answering",
          detail: `no answer for ${Math.round((now - since) / 1000)} s, no output for ${
            Number.isFinite(silentFor) ? `${Math.round(silentFor / 1000)} s` : "its whole life"
          }`,
        });
        stopped.add(b.name);
        continue;
      }
    }
    if (b.memoryBytes !== null && b.memoryBytes >= capBytes) {
      const since = input.memory.overCapSince.get(b.name) ?? now;
      overCapSince.set(b.name, since);
      if (now - since >= BOX_OVER_CAP_MS) {
        stops.push({
          name: b.name,
          tab: b.tab,
          why: "over-memory",
          detail: `${gb(b.memoryBytes)} held, one box may hold ${gb(capBytes)}`,
        });
        stopped.add(b.name);
      }
    }
  }

  let groupPinnedSince: number | null = null;
  if (groupPinned(input.group)) {
    groupPinnedSince = input.memory.groupPinnedSince ?? now;
    if (now - groupPinnedSince >= BOX_GROUP_PINNED_MS && stops.length === 0) {
      const largest = input.boxes
        .filter((b) => b.alive && b.memoryBytes !== null && !stopped.has(b.name))
        .sort((a, b) => b.memoryBytes! - a.memoryBytes!)[0];
      if (largest) {
        stops.push({
          name: largest.name,
          tab: largest.tab,
          why: "builder-at-limit",
          detail: `the builder holds ${gb(input.group!.heldBytes!)} of ${gb(
            input.group!.limitBytes!,
          )}; this box holds ${gb(largest.memoryBytes!)}, the most`,
        });
        // The group gets a full minute to recover before another box goes.
        groupPinnedSince = now;
      }
    }
  }

  return { stops, memory: { unansweredSince, overCapSince, groupPinnedSince } };
}

// ── What a person is told ─────────────────────────────────────────────────

export type StoppedLane = {
  tab: string;
  why: BoxStopWhy;
  /** ISO time the box was stopped. */
  at: string;
};

/** How long a stop is still told (a day: after that it is history). */
export const STOPPED_LANE_TOLD_MS = 24 * 60 * 60_000;
const STOPPED_LANES_MAX = 20;

/** The stops still worth telling, newest first, one per tab. */
export function recentStops(stops: readonly StoppedLane[], now: number): StoppedLane[] {
  const seen = new Set<string>();
  const out: StoppedLane[] = [];
  for (const s of [...stops].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const at = Date.parse(s.at);
    if (!Number.isFinite(at) || now - at > STOPPED_LANE_TOLD_MS) continue;
    const key = s.tab.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= STOPPED_LANES_MAX) break;
  }
  return out;
}

const WHYS: readonly BoxStopWhy[] = ["not-answering", "over-memory", "builder-at-limit"];

/** What a runner sent, kept only where it is well-formed. */
export function sanitizeStoppedLanes(raw: unknown): StoppedLane[] {
  if (!Array.isArray(raw)) return [];
  const out: StoppedLane[] = [];
  for (const r of raw.slice(0, STOPPED_LANES_MAX)) {
    const s = r as Record<string, unknown> | null;
    if (
      s &&
      typeof s.tab === "string" &&
      s.tab.length > 0 &&
      s.tab.length <= 200 &&
      typeof s.at === "string" &&
      Number.isFinite(Date.parse(s.at)) &&
      WHYS.includes(s.why as BoxStopWhy)
    ) {
      out.push({ tab: s.tab, why: s.why as BoxStopWhy, at: new Date(s.at).toISOString() });
    }
  }
  return out;
}

/**
 * The sentence under "<project> isn't open". It says what Loki did and that
 * the work is still there; the Resume row beside it is the way forward.
 */
export function stoppedLaneSentence(why: BoxStopWhy): string {
  switch (why) {
    case "not-answering":
      return "Loki stopped this session because it had stopped answering. Its files and its conversation are kept; resuming starts it fresh.";
    case "over-memory":
      return "Loki stopped this session because one step used more memory than a session may have. Its files and its conversation are kept; resuming starts it fresh.";
    case "builder-at-limit":
      return "Loki stopped this session because the machine ran out of memory and this session held the most. Its files and its conversation are kept; resuming starts it fresh.";
  }
}

/** The same, for one line of a session list. */
export function stoppedLaneShort(why: BoxStopWhy): string {
  switch (why) {
    case "not-answering":
      return "Stopped by Loki: it had stopped answering";
    case "over-memory":
      return "Stopped by Loki: one step used too much memory";
    case "builder-at-limit":
      return "Stopped by Loki: the machine ran out of memory";
  }
}
