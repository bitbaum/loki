/**
 * The runner's side of the frozen-box watchdog (lib/agent-execution/box-watch
 * holds the rules and the story of 10 Dec 2026).
 *
 * It reads what the rules need from the machine itself: the process table
 * (which boxes are alive, without asking podman), each box's memory, the
 * runner's own cgroup, and one `podman inspect` per container with a short
 * timeout, so one frozen container costs one lookup and not the whole census.
 *
 * Every fifteen seconds it stops what the rules name: the box's processes are
 * killed by pid (no command is started for that: under a cgroup at its limit
 * a new process may never get to run), the session is ended like a closed
 * tab, so the heartbeat drops it from the open tabs and a resume starts a
 * fresh box, and the stop is written down with its reason for the Terminal.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import {
  BOX_LOOKUP_FORMAT,
  BOX_WATCH_START,
  boxMemoryCapBytes,
  boxWatchMode,
  boxesFromProcesses,
  laneFromLookup,
  laneNamesFromStore,
  recentStops,
  watchBoxes,
  type BoxLookup,
  type BoxProcesses,
  type BoxReading,
  type BoxStop,
  type BoxWatchMemory,
  type GroupReading,
  type ProcRow,
  type StoppedLane,
} from "@/lib/agent-execution/box-watch";
import type { LaneContainer } from "@/lib/agent-execution/lane-admission";
import { closeLaneContainer, type LaneExec } from "@/lib/agent-execution/lane-close";
import { sandboxContainerName } from "@/lib/agent-execution/sandbox";
import {
  isPtyBacked,
  listPtyTabs,
  ptyLastOutputAt,
  runnerWorkspaceId,
  terminatePty,
} from "./pty-runtime";

const LOOKUP_TIMEOUT_MS = 5_000;
const PASS_MS = 15_000;

// ── Reading the machine ───────────────────────────────────────────────────

/** Every process: pid, parent, arguments, start time. Empty where there is no /proc. */
export function readProcesses(): ProcRow[] {
  let entries: string[];
  try {
    entries = fs.readdirSync("/proc");
  } catch {
    return [];
  }
  const rows: ProcRow[] = [];
  for (const e of entries) {
    if (!/^\d+$/.test(e)) continue;
    try {
      const stat = fs.readFileSync(`/proc/${e}/stat`, "utf8");
      // The name may hold spaces and brackets; the fields start after the last ")".
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const args = fs.readFileSync(`/proc/${e}/cmdline`, "utf8").split("\0").filter(Boolean);
      rows.push({
        pid: Number(e),
        ppid: Number(fields[1]) || 0,
        args,
        started: Number(fields[19]) || 0,
      });
    } catch {
      /* gone between the listing and the read */
    }
  }
  return rows;
}

/**
 * What a box holds: the larger of its processes' own share of memory and the
 * sandbox's memory file. gVisor keeps a sandbox's memory in one file in
 * memory; that file was the 7.5 GB of 10 Dec, and not all of it is mapped by
 * a process at any moment.
 */
function readBoxMemory(box: BoxProcesses, rows: ReadonlyMap<number, ProcRow>): number | null {
  let pss = 0;
  let measured = false;
  let memoryFile = 0;
  for (const pid of box.pids) {
    try {
      const m = fs.readFileSync(`/proc/${pid}/smaps_rollup`, "utf8").match(/^Pss:\s+(\d+)\s*kB/m);
      if (m) {
        pss += Number(m[1]) * 1024;
        measured = true;
      }
    } catch {
      /* not ours to read, or gone */
    }
    if (!(rows.get(pid)?.args[0] ?? "").includes("runsc")) continue;
    try {
      for (const fd of fs.readdirSync(`/proc/${pid}/fd`)) {
        const at = `/proc/${pid}/fd/${fd}`;
        if (!fs.readlinkSync(at).includes("runsc-memory")) continue;
        memoryFile = Math.max(memoryFile, fs.statSync(at).blocks * 512);
      }
    } catch {
      /* gone, or not ours */
    }
  }
  if (!measured && memoryFile === 0) return null;
  return Math.max(pss, memoryFile);
}

const readNumber = (file: string): number | null => {
  try {
    const raw = fs.readFileSync(file, "utf8").trim();
    const n = Number(raw);
    return raw !== "max" && Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
};

/**
 * The runner's cgroup and the ones above it: the tightest limit among them,
 * and what is held and stalled at that level. Null where cgroups are not v2.
 */
export function readGroup(): GroupReading | null {
  let own: string;
  try {
    const line = fs
      .readFileSync("/proc/self/cgroup", "utf8")
      .split("\n")
      .find((l) => l.startsWith("0::"));
    if (!line) return null;
    own = line.slice(3).trim();
  } catch {
    return null;
  }
  let tightest: { dir: string; limit: number } | null = null;
  for (let rel = own; rel && rel !== "/"; rel = path.posix.dirname(rel)) {
    const dir = path.join("/sys/fs/cgroup", rel);
    const limits = [readNumber(`${dir}/memory.high`), readNumber(`${dir}/memory.max`)].filter(
      (n): n is number => n !== null && n > 0,
    );
    if (limits.length === 0) continue;
    const limit = Math.min(...limits);
    if (!tightest || limit < tightest.limit) tightest = { dir, limit };
  }
  if (!tightest) return { limitBytes: null, heldBytes: null, stalledPercent: null };
  let heldBytes: number | null = null;
  try {
    const stat = fs.readFileSync(`${tightest.dir}/memory.stat`, "utf8");
    const of = (key: string) => Number(stat.match(new RegExp(`^${key} (\\d+)`, "m"))?.[1] ?? NaN);
    const held = of("anon") + of("shmem");
    heldBytes = Number.isFinite(held) ? held : null;
  } catch {
    /* unreadable: the rule treats it as unknown */
  }
  let stalledPercent: number | null = null;
  try {
    const m = fs
      .readFileSync(`${tightest.dir}/memory.pressure`, "utf8")
      .match(/^full avg10=([\d.]+)/m);
    stalledPercent = m ? Number(m[1]) : null;
  } catch {
    /* no pressure file on this kernel */
  }
  return { limitBytes: tightest.limit, heldBytes, stalledPercent };
}

/** One container's own lookup. A timeout is "silent", an error is "unknown". */
function lookup(name: string): Promise<BoxLookup> {
  return new Promise((resolve) => {
    execFile(
      "podman",
      ["inspect", "--type", "container", "--format", BOX_LOOKUP_FORMAT, name],
      { timeout: LOOKUP_TIMEOUT_MS, killSignal: "SIGKILL" },
      (error, stdout) => {
        if (!error) return resolve({ kind: "answered", stdout: String(stdout ?? "") });
        resolve(error.killed || error.signal ? { kind: "silent" } : { kind: "unknown" });
      },
    );
  });
}

function storeNames(): string[] {
  const dataHome = process.env.XDG_DATA_HOME?.trim() || path.join(os.homedir(), ".local", "share");
  const file =
    process.env.LOKI_PODMAN_CONTAINERS_FILE?.trim() ||
    path.join(dataHome, "containers", "storage", "overlay-containers", "containers.json");
  try {
    return laneNamesFromStore(fs.readFileSync(file, "utf8")) ?? [];
  } catch {
    return [];
  }
}

// ── The census ────────────────────────────────────────────────────────────

export type BoxCensus = { lanes: LaneContainer[]; readings: BoxReading[]; boxes: BoxProcesses[] };

/**
 * Every lane container, each from its own lookup. The names come from the
 * process table and from podman's store file; no `podman ps`.
 */
export async function boxCensus(): Promise<BoxCensus> {
  const rows = readProcesses();
  const byPid = new Map(rows.map((r) => [r.pid, r] as const));
  const boxes = boxesFromProcesses(rows);
  const alive = new Map(boxes.map((b) => [b.name, b] as const));
  const names = [...new Set([...alive.keys(), ...storeNames()])];

  // Which tab a name belongs to, when the runner holds that tab: the name
  // starts with the tab's hash. Of two boxes for one tab, the session's is
  // the one that started last.
  const prefixes = listPtyTabs().map(
    (tab) => [sandboxContainerName(runnerWorkspaceId(tab)), tab] as const,
  );
  const newestFor = new Map<string, string>();
  for (const [prefix, tab] of prefixes) {
    const mine = boxes.filter((b) => b.name.startsWith(prefix));
    const newest = mine.sort((a, b) => b.started - a.started)[0];
    if (newest) newestFor.set(newest.name, tab);
  }

  const looked = await Promise.all(
    names.map(async (name) => [name, await lookup(name)] as const),
  );
  const lanes: LaneContainer[] = [];
  const readings: BoxReading[] = [];
  for (const [name, found] of looked) {
    const box = alive.get(name);
    const lane = laneFromLookup({
      name,
      lookup: found,
      alive: Boolean(box),
      sessionTab: newestFor.get(name) ?? null,
    });
    if (!lane) continue;
    lanes.push(lane);
    if (!box) continue;
    // Only the session's own box is tied to the session's screen.
    const sessionTab = newestFor.get(name) ?? null;
    readings.push({
      name,
      tab: sessionTab,
      alive: true,
      answered: found.kind === "answered",
      memoryBytes: readBoxMemory(box, byPid),
      lastOutputAt: sessionTab ? ptyLastOutputAt(sessionTab) : null,
    });
  }
  return { lanes, readings, boxes };
}

// ── Stops, written down ───────────────────────────────────────────────────

const stopsFile = () => path.join(os.homedir(), ".loki", "box-stops.json");
let stops: StoppedLane[] | null = null;

function loadStops(): StoppedLane[] {
  if (stops) return stops;
  try {
    const raw = JSON.parse(fs.readFileSync(stopsFile(), "utf8")) as unknown;
    stops = Array.isArray(raw) ? (raw as StoppedLane[]) : [];
  } catch {
    stops = [];
  }
  return stops;
}

/** The boxes this runner stopped in the last day, for the heartbeat. */
export function stoppedLanes(now = Date.now()): StoppedLane[] {
  return recentStops(loadStops(), now);
}

function recordStop(tab: string, why: BoxStop["why"], now: number): void {
  stops = recentStops([{ tab, why, at: new Date(now).toISOString() }, ...loadStops()], now);
  try {
    fs.mkdirSync(path.dirname(stopsFile()), { recursive: true });
    fs.writeFileSync(`${stopsFile()}.tmp`, JSON.stringify(stops, null, 2));
    fs.renameSync(`${stopsFile()}.tmp`, stopsFile());
  } catch (e) {
    console.warn(`[box-watch] could not write the stop down: ${(e as Error).message}`);
  }
}

// ── Acting ────────────────────────────────────────────────────────────────

const exec: LaneExec = (cmd, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs }, (error, stdout) =>
      resolve({ ok: !error, stdout: String(stdout ?? "") }),
    );
  });

async function stopBox(stop: BoxStop, box: BoxProcesses | undefined, now: number): Promise<void> {
  // By pid, the monitor last: it is what reports the exit to podman.
  const pids = [...(box?.pids ?? [])].reverse();
  let killed = 0;
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGKILL");
      killed += 1;
    } catch {
      /* already gone */
    }
  }
  if (stop.tab && isPtyBacked(stop.tab)) {
    recordStop(stop.tab, stop.why, now);
    // Ends the session like a closed tab: forgotten, its container removed.
    await terminatePty(stop.tab).catch((e) =>
      console.warn(`[box-watch] ${stop.tab}: ${e instanceof Error ? e.message : String(e)}`),
    );
  } else {
    const runtimeDir = process.env.XDG_RUNTIME_DIR;
    void closeLaneContainer(stop.name, {
      exec,
      runscRoot:
        process.env.LOKI_SANDBOX_OCI_RUNTIME === "runsc" && runtimeDir
          ? path.join(runtimeDir, "runsc")
          : null,
    }).then((r) => {
      if (!r.gone) console.error(`[box-watch] STUCK ${stop.name}: ${r.steps.join(" → ")}`);
    });
  }
  console.warn(
    `[box-watch] stopped ${stop.name}${stop.tab ? ` (${stop.tab})` : ""}: ${stop.why} (${stop.detail}); ${killed} processes killed`,
  );
}

/**
 * Start the watch. Only where boxes are podman containers (the cloud
 * builder); LOKI_BOX_WATCHDOG=log says what it would stop, =off stops it.
 * `onStopped` runs after a pass that stopped something (the heartbeat).
 */
export function startBoxWatch(
  onStopped: () => void,
  env: Record<string, string | undefined> = process.env,
): void {
  if (env.LOKI_EXECUTOR !== "sandbox" || (env.LOKI_SANDBOX_RUNTIME ?? "").trim() !== "podman") {
    return;
  }
  const mode = boxWatchMode(env);
  if (mode === "off") return;
  const capBytes = boxMemoryCapBytes(env);
  let memory: BoxWatchMemory = BOX_WATCH_START;
  let running = false;
  const pass = async () => {
    if (running) return;
    running = true;
    try {
      const now = Date.now();
      const census = await boxCensus();
      const verdict = watchBoxes({
        boxes: census.readings,
        group: readGroup(),
        memory,
        capBytes,
        now,
      });
      memory = verdict.memory;
      for (const stop of verdict.stops) {
        if (mode === "log") {
          console.log(`[box-watch] would stop ${stop.name}: ${stop.why} (${stop.detail})`);
          continue;
        }
        await stopBox(
          stop,
          census.boxes.find((b) => b.name === stop.name),
          now,
        );
      }
      if (mode === "act" && verdict.stops.length > 0) onStopped();
    } catch (e) {
      console.warn(`[box-watch] pass failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      running = false;
    }
  };
  console.log(
    `[box-watch] on (${mode}); one box may hold ${(capBytes / 1024 ** 3).toFixed(1)} GB`,
  );
  void pass();
  setInterval(() => void pass(), PASS_MS).unref?.();
}
