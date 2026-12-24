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
 *   - a box that holds more memory than one box may have is warned at 80% of
 *     the cap, and stopped only when the machine itself is under pressure, so
 *     a heavy step on a machine with free memory is not killed (21 Dec 2026);
 *   - when the runner's whole group sits at its limit and is stalled, the
 *     largest box is stopped.
 *
 * A stop for memory is announced first (R137): the session and its owner are
 * told a minute ahead, and it happens only when every reading in that minute
 * was believable and still said the same.
 *
 * A memory reading larger than the machine, or than the builder's whole
 * cgroup, is wrong and nothing is done about it: on 22 Dec 2026 a healthy
 * session was stopped at "30.3 GB held" on a 15 GB machine (box-memory).
 *
 * Pure: no clock, no /proc, no podman. desktop/src/main/box-watch.ts reads
 * and acts; scripts/test/box-watch.ts pins every case.
 */
import { boxMemoryBound, type BoxMemorySource } from "./box-memory";
import { LANE_CONTAINER_PREFIX, type LaneContainer, type LaneState } from "./lane-admission";

/** A lookup that has not answered for this long, on a silent box, is frozen. */
export const BOX_UNANSWERED_MS = 3 * 60_000;
/** A session is told this long before it is stopped for memory. */
export const BOX_NOTICE_MS = 60_000;
/** Believable readings in a row, the first one included, before that stop. */
export const BOX_NOTICE_READINGS = 4;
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
/** Warn in Activity once a box holds this share of its cap. */
export const BOX_MEMORY_WARN_SHARE = 0.8;
/**
 * Adaptive cap: at least the configured size, and this share of MemAvailable
 * when the machine has more to spare. Never above total minus the reserve.
 */
export const BOX_MEMORY_AVAILABLE_SHARE = 0.5;
/** Memory kept for the app, the database and the runner; matches the lane floor. */
export const BOX_MEMORY_RESERVE_BYTES = 3 * 1024 ** 3;
/** MemAvailable below this: the machine is under pressure. */
export const BOX_PRESSURE_AVAILABLE_BYTES = 3 * 1024 ** 3;
/** PSI memory `some avg10` above this: tasks are waiting for memory. */
export const BOX_PRESSURE_PSI_SOME_AVG10 = 10;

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

export type MachineMemory = {
  memAvailableBytes: number | null;
  memTotalBytes: number | null;
  /** `/proc/pressure/memory` `some avg10`; null when the kernel has no PSI. */
  psiSomeAvg10: number | null;
};

/**
 * The most memory one box may hold. The configured size (`LOKI_BOX_MEMORY_MAX`,
 * default 4.5 GB) is the floor; when MemAvailable is large the cap rises to
 * half of it; it never exceeds total minus the reserve.
 */
export function boxMemoryCapBytes(
  env: Record<string, string | undefined> = process.env,
  machine?: Pick<MachineMemory, "memAvailableBytes" | "memTotalBytes"> | null,
): number {
  const configured = parseMemorySize(env.LOKI_BOX_MEMORY_MAX) ?? BOX_MEMORY_MAX_DEFAULT_BYTES;
  const available = machine?.memAvailableBytes;
  const share =
    available !== null && available !== undefined && available > 0
      ? Math.round(available * BOX_MEMORY_AVAILABLE_SHARE)
      : 0;
  let cap = Math.max(configured, share);
  const total = machine?.memTotalBytes;
  if (total !== null && total !== undefined && total > 0) {
    cap = Math.min(cap, Math.max(0, total - BOX_MEMORY_RESERVE_BYTES));
  }
  return cap;
}

/** The machine itself is short of memory, or its tasks are waiting for it. */
export function machineUnderPressure(machine: MachineMemory | null): boolean {
  if (!machine) return false;
  if (
    machine.memAvailableBytes !== null &&
    machine.memAvailableBytes < BOX_PRESSURE_AVAILABLE_BYTES
  ) {
    return true;
  }
  if (machine.psiSomeAvg10 !== null && machine.psiSomeAvg10 >= BOX_PRESSURE_PSI_SOME_AVG10) {
    return true;
  }
  return false;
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
  /** Which source `memoryBytes` came from; null when unmeasured. */
  memorySource?: BoxMemorySource | null;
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
  heldBytes?: number;
  capBytes?: number;
};

export type BoxWarnWhy =
  | "near-cap"
  | "over-cap-free"
  | "will-stop"
  | "will-stop-builder"
  // Told by the guard inside the session (lib/command-guard): one command is
  // near the limit, or was stopped there while its session went on.
  | "command-near-limit"
  | "command-stopped";

export type BoxWarn = {
  name: string;
  tab: string | null;
  why: BoxWarnWhy;
  heldBytes: number;
  capBytes: number;
  source: string | null;
};

/** A memory reading that cannot be true, and so was not acted on. */
export type BoxRefusedReading = {
  name: string;
  tab: string | null;
  heldBytes: number;
  boundBytes: number;
  source: string | null;
};

/** A stop that was announced and has not happened. */
export type StopNotice = { since: number; readings: number };

export type BoxWatchMemory = {
  /** When each box was first seen not answering. */
  unansweredSince: ReadonlyMap<string, number>;
  /** Boxes told they will be stopped: since when, and how many readings agreed. */
  notice: ReadonlyMap<string, StopNotice>;
  /** When the group was first seen pinned at its limit, or null. */
  groupPinnedSince: number | null;
  /** Boxes already warned this climb, so Activity is not filled every pass. */
  warned: ReadonlySet<string>;
  /** Boxes whose reading was refused last pass, so the log says it once. */
  refused: ReadonlySet<string>;
};

export const BOX_WATCH_START: BoxWatchMemory = {
  unansweredSince: new Map(),
  notice: new Map(),
  groupPinnedSince: null,
  warned: new Set(),
  refused: new Set(),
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

const sourceWord = (source: BoxReading["memorySource"]) =>
  source ? `, measured from ${source}` : "";

/**
 * One pass: which boxes to stop now, which to warn about, and what to
 * remember for the next pass. A box is named at most once, for the first
 * rule it meets.
 */
export function watchBoxes(input: {
  boxes: readonly BoxReading[];
  group: GroupReading | null;
  memory: BoxWatchMemory;
  capBytes: number;
  now: number;
  machine?: MachineMemory | null;
  /** What the builder's own cgroup is charged (memory.current); null when unread. */
  builderBytes?: number | null;
}): {
  stops: BoxStop[];
  warnings: BoxWarn[];
  refused: BoxRefusedReading[];
  memory: BoxWatchMemory;
} {
  const { now, capBytes } = input;
  const refused: BoxRefusedReading[] = [];
  const refusedNames = new Set<string>();
  // A reading that cannot be true counts as not measured, for every rule.
  const boxes = input.boxes.map((b) => {
    const boundBytes = boxMemoryBound(b.memorySource ?? null, {
      builderBytes: input.builderBytes ?? null,
      machineTotalBytes: input.machine?.memTotalBytes ?? null,
    });
    if (b.memoryBytes === null || boundBytes === null || b.memoryBytes <= boundBytes) return b;
    refusedNames.add(b.name);
    if (!input.memory.refused.has(b.name)) {
      refused.push({
        name: b.name,
        tab: b.tab,
        heldBytes: b.memoryBytes,
        boundBytes,
        source: b.memorySource ?? null,
      });
    }
    return { ...b, memoryBytes: null };
  });
  const unansweredSince = new Map<string, number>();
  const notice = new Map<string, StopNotice>();
  const warned = new Set<string>();
  const stops: BoxStop[] = [];
  const warnings: BoxWarn[] = [];
  const stopped = new Set<string>();
  const pressure = machineUnderPressure(input.machine ?? null);
  const warnAt = capBytes * BOX_MEMORY_WARN_SHARE;
  /**
   * One more reading that says this box should go. The first one announces
   * the stop; true once the minute is over and every reading agreed. A pass
   * that does not call this forgets the notice, so the count starts again.
   */
  const noticeIsUp = (b: BoxReading, why: BoxWarnWhy): boolean => {
    const before = input.memory.notice.get(b.name);
    const n = { since: before?.since ?? now, readings: (before?.readings ?? 0) + 1 };
    notice.set(b.name, n);
    if (!before) {
      warnings.push({
        name: b.name,
        tab: b.tab,
        why,
        heldBytes: b.memoryBytes!,
        capBytes,
        source: b.memorySource ?? null,
      });
    }
    return now - n.since >= BOX_NOTICE_MS && n.readings >= BOX_NOTICE_READINGS;
  };

  for (const b of boxes) {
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
    if (b.memoryBytes !== null && b.memoryBytes >= warnAt) {
      const over = b.memoryBytes >= capBytes;
      if (over && pressure) {
        if (noticeIsUp(b, "will-stop")) {
          stops.push({
            name: b.name,
            tab: b.tab,
            why: "over-memory",
            detail: `${gb(b.memoryBytes)} held, one box may hold ${gb(capBytes)}${sourceWord(
              b.memorySource,
            )}`,
            heldBytes: b.memoryBytes,
            capBytes,
          });
          stopped.add(b.name);
        }
        warned.add(b.name);
        continue;
      }
      const already = input.memory.warned.has(b.name);
      warned.add(b.name);
      if (!already) {
        warnings.push({
          name: b.name,
          tab: b.tab,
          why: over ? "over-cap-free" : "near-cap",
          heldBytes: b.memoryBytes,
          capBytes,
          source: b.memorySource ?? null,
        });
      }
    }
  }

  let groupPinnedSince: number | null = null;
  if (groupPinned(input.group)) {
    groupPinnedSince = input.memory.groupPinnedSince ?? now;
    const largest = boxes
      .filter((b) => b.alive && b.memoryBytes !== null && !stopped.has(b.name))
      .sort((a, b) => b.memoryBytes! - a.memoryBytes!)[0];
    if (largest && stops.length === 0) {
      // Over its own cap as well: this pass counted and told it above.
      const up = notice.has(largest.name)
        ? now - notice.get(largest.name)!.since >= BOX_NOTICE_MS
        : noticeIsUp(largest, "will-stop-builder");
      if (up && now - groupPinnedSince >= BOX_GROUP_PINNED_MS) {
        stops.push({
          name: largest.name,
          tab: largest.tab,
          why: "builder-at-limit",
          detail: `the builder holds ${gb(input.group!.heldBytes!)} of ${gb(
            input.group!.limitBytes!,
          )}; this box holds ${gb(largest.memoryBytes!)}, the most${sourceWord(
            largest.memorySource,
          )}`,
          heldBytes: largest.memoryBytes!,
        });
        // The group gets a full minute to recover before another box goes.
        groupPinnedSince = now;
      }
    }
  }

  return {
    stops,
    warnings,
    refused,
    memory: {
      unansweredSince,
      notice,
      groupPinnedSince,
      warned,
      refused: refusedNames,
    },
  };
}

// ── What a person is told ─────────────────────────────────────────────────

export type StoppedLane = {
  tab: string;
  why: BoxStopWhy;
  /** ISO time the box was stopped. */
  at: string;
  /** What it held and what it may hold, when the stop measured them. */
  heldBytes?: number;
  capBytes?: number;
  /** Whether its uncommitted files were copied before the stop (R67). Absent
   *  when the runner did not say. */
  filesKept?: boolean;
};

/** A stop as the words need it: the reason, and the sizes where known. */
export type StoppedWhy = Pick<StoppedLane, "why" | "heldBytes" | "capBytes" | "filesKept">;

export type WarnedLane = {
  tab: string;
  why: BoxWarnWhy;
  heldBytes: number;
  capBytes: number;
  at: string;
  /** The command it is about, in one or two words (lib/command-guard). */
  command?: string;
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
const WARN_WHYS: readonly BoxWarnWhy[] = [
  "near-cap",
  "over-cap-free",
  "will-stop",
  "will-stop-builder",
  "command-near-limit",
  "command-stopped",
];

export function sanitizeWarnedLanes(raw: unknown): WarnedLane[] {
  if (!Array.isArray(raw)) return [];
  const out: WarnedLane[] = [];
  for (const r of raw.slice(0, STOPPED_LANES_MAX)) {
    const s = r as Record<string, unknown> | null;
    if (
      s &&
      typeof s.tab === "string" &&
      s.tab.length > 0 &&
      s.tab.length <= 200 &&
      typeof s.at === "string" &&
      Number.isFinite(Date.parse(s.at)) &&
      WARN_WHYS.includes(s.why as BoxWarnWhy) &&
      typeof s.heldBytes === "number" &&
      Number.isFinite(s.heldBytes) &&
      typeof s.capBytes === "number" &&
      Number.isFinite(s.capBytes)
    ) {
      out.push({
        tab: s.tab,
        why: s.why as BoxWarnWhy,
        heldBytes: s.heldBytes,
        capBytes: s.capBytes,
        at: new Date(s.at).toISOString(),
        ...(typeof s.command === "string" && s.command ? { command: s.command.slice(0, 80) } : {}),
      });
    }
  }
  return out;
}

export function recentWarnings(warnings: readonly WarnedLane[], now: number): WarnedLane[] {
  const seen = new Set<string>();
  const out: WarnedLane[] = [];
  for (const s of [...warnings].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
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
      const size = (v: unknown) =>
        typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;
      const heldBytes = size(s.heldBytes);
      const capBytes = size(s.capBytes);
      out.push({
        tab: s.tab,
        why: s.why as BoxStopWhy,
        at: new Date(s.at).toISOString(),
        ...(heldBytes !== undefined ? { heldBytes } : {}),
        ...(capBytes !== undefined ? { capBytes } : {}),
        ...(typeof s.filesKept === "boolean" ? { filesKept: s.filesKept } : {}),
      });
    }
  }
  return out;
}

/** "memory 10.8 GB of 7.0 GB", or null when the stop did not measure both. */
export function stopUsedWords(stop: { heldBytes?: number; capBytes?: number }): string | null {
  return stop.heldBytes && stop.capBytes
    ? `memory ${gb(stop.heldBytes)} of ${gb(stop.capBytes)}`
    : null;
}

/**
 * The sentence under "<project> isn't open". It says what Loki did and that
 * the work is still there; the Resume row beside it is the way forward.
 */
export function stoppedLaneSentence(stop: StoppedWhy): string {
  const used = stopUsedWords(stop);
  // "Its files are kept" only when nothing says otherwise (R67).
  const kept =
    stop.filesKept === false
      ? "Its conversation is kept, but Loki could not copy its uncommitted files before the stop, so check them first; Resume starts it again."
      : "Its files and its conversation are kept; Resume starts it again in the same folder.";
  switch (stop.why) {
    case "not-answering":
      return `Loki stopped this session because it had stopped answering. ${kept}`;
    case "over-memory":
      if (used)
        return `Stopped by Loki: ${used}. Loki stops a session that needs more memory than it may have when the machine runs short. ${kept}`;
      return `Loki stopped this session because one step used more memory than a session may have. ${kept}`;
    case "builder-at-limit":
      return `Loki stopped this session because the machine ran out of memory and this session held the most. ${kept}`;
  }
}

/** How Loki's own words for picking a session up end. */
export const RESUME_CLOSING =
  "Continue the same work from the files in this folder. First say in two lines where things stand.";

/** Loki's words for picking a session up, never what the session is for. */
export const isResumePrompt = (text: string | null | undefined): boolean =>
  Boolean(text?.includes(RESUME_CLOSING));

/** Told to the AI tool when Resume starts a fresh CLI in the kept folder. */
export function resumeAfterStopPrompt(why: BoxStopWhy | null, folder: string | null): string {
  const where = folder ? ` The worktree is still at ${folder}.` : "";
  const cause =
    why === "over-memory"
      ? "Loki stopped the previous session because it used more memory than a session may have."
      : why === "builder-at-limit"
        ? "Loki stopped the previous session because the machine ran out of memory."
        : why === "not-answering"
          ? "Loki stopped the previous session because it had stopped answering."
          : "The previous session ended.";
  return `${cause}${where} ${RESUME_CLOSING}`;
}

export function warnedLaneSentence(
  warn: Pick<WarnedLane, "why" | "heldBytes" | "capBytes" | "command">,
): string {
  const held = gb(warn.heldBytes);
  const cap = gb(warn.capBytes);
  if (warn.why === "command-stopped") {
    return `${warn.command ?? "A command"} took the session to ${held} of the ${cap} it may have, so Loki stopped that command. The session is still open and its AI tool was told why.`;
  }
  if (warn.why === "command-near-limit") {
    return `${warn.command ?? "A command"} has taken the session to ${held} of the ${cap} it may have. If it needs more, the command is stopped, not the session.`;
  }
  if (warn.why === "over-cap-free") {
    return `This session holds ${held}, over the ${cap} a session may have. The machine still has free memory, so it was not stopped.`;
  }
  if (warn.why === "will-stop") {
    return `This session holds ${held}, over the ${cap} a session may have, and the machine is short of memory. Loki stops it in about a minute unless it lets go of some. Its files are kept.`;
  }
  if (warn.why === "will-stop-builder") {
    return `The machine is out of memory and this session holds the most, ${held}. Loki stops it in about a minute unless memory is freed. Its files are kept.`;
  }
  return `This session holds ${held} of the ${cap} a session may have. It is still running.`;
}

export function isStopNotice(why: BoxWarnWhy): boolean {
  return why === "will-stop" || why === "will-stop-builder";
}

/** What the session's own AI tool is told a minute before it is stopped. */
export function stopNoticePrompt(warn: Pick<WarnedLane, "why" | "heldBytes" | "capBytes">): string {
  return `Message from Loki, not from the person: ${warnedLaneSentence(warn)} End the heaviest command you started, and commit what you have now.`;
}

/** Asked again at most this often. */
export const SAVE_ASK_EVERY_MS = 30 * 60_000;

/** What it is told near its limit, before anything is stopped (R39). */
export function nearCapPrompt(warn: Pick<WarnedLane, "why" | "heldBytes" | "capBytes">): string {
  return `Message from Loki, not from the person: ${warnedLaneSentence(warn)} Commit what you have now, end the heavy commands you no longer need, then go on.`;
}

/** The same on the session itself, read later: what it held then, and the rule. */
export function memoryWarningWords(
  warn: Pick<WarnedLane, "heldBytes" | "capBytes"> & { why?: BoxWarnWhy },
): {
  held: string;
  rule: string;
} {
  return {
    held: `Held ${gb(warn.heldBytes)} of the ${gb(warn.capBytes)} it may have`,
    rule:
      warn.why && isStopNotice(warn.why)
        ? "The computer was short of memory, and Loki said it would stop this session unless memory was freed. Its files are kept."
        : "Loki on this computer stops a session that goes over when the computer runs short. Its files are kept.",
  };
}

/** The same, for one line of a session list. */
export function stoppedLaneShort(stop: StoppedWhy): string {
  const used = stopUsedWords(stop);
  switch (stop.why) {
    case "not-answering":
      return "Stopped by Loki: it had stopped answering";
    case "over-memory":
      return used ? `Stopped by Loki: ${used}` : "Stopped by Loki: one step used too much memory";
    case "builder-at-limit":
      return "Stopped by Loki: the machine ran out of memory";
  }
}
