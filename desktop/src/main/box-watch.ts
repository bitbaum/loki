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
  isStopNotice,
  laneFromLookup,
  laneNamesFromStore,
  recentStops,
  recentWarnings,
  nearCapPrompt,
  SAVE_ASK_EVERY_MS,
  stopNoticePrompt,
  watchBoxes,
  type BoxLookup,
  type BoxProcesses,
  type BoxReading,
  type BoxStop,
  type BoxWatchMemory,
  type GroupReading,
  type MachineMemory,
  type ProcRow,
  type StoppedLane,
  type WarnedLane,
} from "@/lib/agent-execution/box-watch";
import { withFileLimits } from "@/lib/capacity/limits-file";
import { noteBoxMemory } from "./session-ends";
import { SNAPSHOT_URGENT_MS, snapshotWorktree } from "@/lib/session-snapshot";
import { lokiStateFile } from "@/lib/agent-execution/state-dir";
import {
  cgroupIsTheBox,
  cgroupWorkingSetBytes,
  measureBoxMemory,
  parseMemoryStatInactiveFile,
  parseSmapsPssBytes,
  parseSmapsPssOutsideShmemBytes,
  parseStatusRssBytes,
  type BoxMemoryReading,
} from "@/lib/agent-execution/box-memory";
import { sealedSessions } from "@/lib/command-guard";
import type { LaneContainer } from "@/lib/agent-execution/lane-admission";
import { closeLaneContainer, type LaneExec } from "@/lib/agent-execution/lane-close";
import { sandboxContainerName } from "@/lib/agent-execution/sandbox";
import {
  isPtyBacked,
  tellSession,
  listPtyTabs,
  noteSessionEnd,
  ptyDirForTab,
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

function readCgroupPath(pid: number | "self"): string | null {
  try {
    const line = fs
      .readFileSync(pid === "self" ? "/proc/self/cgroup" : `/proc/${pid}/cgroup`, "utf8")
      .split("\n")
      .find((l) => l.startsWith("0::"));
    return line ? line.slice(3).trim() : null;
  } catch {
    return null;
  }
}

/**
 * The container's own cgroup working set, when the box does not share the
 * runner's cgroup. Null when cgroups are off or the files cannot be read.
 */
function readBoxCgroupBytes(box: BoxProcesses): number | null {
  const runner = readCgroupPath("self");
  const pid = box.pids[0];
  if (pid === undefined) return null;
  const rel = readCgroupPath(pid);
  if (!cgroupIsTheBox(rel, runner) || !rel) return null;
  const dir = path.join("/sys/fs/cgroup", rel);
  const current = readNumber(`${dir}/memory.current`);
  if (current === null) return null;
  let inactive: number | null = null;
  try {
    inactive = parseMemoryStatInactiveFile(fs.readFileSync(`${dir}/memory.stat`, "utf8"));
  } catch {
    /* no stat: subtract nothing */
  }
  return cgroupWorkingSetBytes(current, inactive);
}

function readPidMetric(pid: number, kind: "pss" | "pss-outside-shmem" | "rss"): number | null {
  try {
    if (kind === "rss") {
      return parseStatusRssBytes(fs.readFileSync(`/proc/${pid}/status`, "utf8"));
    }
    const smaps = fs.readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
    return kind === "pss" ? parseSmapsPssBytes(smaps) : parseSmapsPssOutsideShmemBytes(smaps);
  } catch {
    return null;
  }
}

function readMemoryFileBytes(box: BoxProcesses, rows: ReadonlyMap<number, ProcRow>): number {
  let memoryFile = 0;
  for (const pid of box.pids) {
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
  return memoryFile;
}

/**
 * What a box holds, from the most accurate source that answered: the
 * container's cgroup; for a gVisor box without one, its memory file plus its
 * helpers; else PSS, then RSS. The source is kept so a stop line can say which
 * one was used. The rule is lib/agent-execution/box-memory `measureBoxMemory`.
 */
export function readBoxMemory(
  box: BoxProcesses,
  rows: ReadonlyMap<number, ProcRow>,
): BoxMemoryReading | null {
  const cgroupBytes = readBoxCgroupBytes(box);
  return measureBoxMemory({
    pids: box.pids,
    argsOf: (pid) => rows.get(pid)?.args ?? [],
    // A zero reading is an empty or unaccounted group, not a box holding nothing.
    cgroupBytes: cgroupBytes !== null && cgroupBytes > 0 ? cgroupBytes : null,
    memoryFileBytes: readMemoryFileBytes(box, rows),
    pssOf: (pid) => readPidMetric(pid, "pss"),
    pssOutsideShmemOf: (pid) => readPidMetric(pid, "pss-outside-shmem"),
    rssOf: (pid) => readPidMetric(pid, "rss"),
  });
}

/** Everything the builder's own cgroup is charged, with every box that shares it. */
export function readBuilderBytes(): number | null {
  const own = readCgroupPath("self");
  // The root group has no memory.current, and would be the whole machine.
  if (!own || own === "/") return null;
  return readNumber(path.join("/sys/fs/cgroup", own, "memory.current"));
}

/** MemAvailable, MemTotal and PSI `some avg10` for the adaptive cap and the kill rule. */
export function readMachineMemory(): MachineMemory {
  let memAvailableBytes: number | null = null;
  let memTotalBytes: number | null = null;
  try {
    const text = fs.readFileSync("/proc/meminfo", "utf8");
    const kb = (key: string) => {
      const m = text.match(new RegExp(`^${key}:\\s+(\\d+)\\s*kB`, "m"));
      return m ? Number(m[1]) * 1024 : null;
    };
    memAvailableBytes = kb("MemAvailable");
    memTotalBytes = kb("MemTotal");
  } catch {
    memAvailableBytes = os.freemem();
    memTotalBytes = os.totalmem();
  }
  let psiSomeAvg10: number | null = null;
  try {
    const m = fs.readFileSync("/proc/pressure/memory", "utf8").match(/^some avg10=([\d.]+)/m);
    psiSomeAvg10 = m ? Number(m[1]) : null;
  } catch {
    /* no PSI on this kernel */
  }
  return { memAvailableBytes, memTotalBytes, psiSomeAvg10 };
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

export type LimitLevel = { limitBytes: number; heldBytes: number };

/**
 * The builder's cgroup and every one above it that has a limit, with what is
 * held there that cannot be given back. `readGroup` names the smallest limit;
 * the one that is reached first can be a larger one that others fill too.
 */
export function readLimitLevels(): LimitLevel[] {
  const levels: LimitLevel[] = [];
  for (let rel = readCgroupPath("self"); rel && rel !== "/"; rel = path.posix.dirname(rel)) {
    const dir = path.join("/sys/fs/cgroup", rel);
    const limits = [readNumber(`${dir}/memory.high`), readNumber(`${dir}/memory.max`)].filter(
      (n): n is number => n !== null && n > 0,
    );
    if (limits.length === 0) continue;
    try {
      const stat = fs.readFileSync(`${dir}/memory.stat`, "utf8");
      const of = (key: string) => Number(stat.match(new RegExp(`^${key} (\\d+)`, "m"))?.[1] ?? NaN);
      const heldBytes = of("anon") + of("shmem");
      if (Number.isFinite(heldBytes)) levels.push({ limitBytes: Math.min(...limits), heldBytes });
    } catch {
      /* unreadable: not a level we can say anything about */
    }
  }
  return levels;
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
    const held = readBoxMemory(box, byPid);
    readings.push({
      name,
      tab: sessionTab,
      alive: true,
      answered: found.kind === "answered",
      memoryBytes: held?.bytes ?? null,
      memorySource: held?.source ?? null,
      lastOutputAt: sessionTab ? ptyLastOutputAt(sessionTab) : null,
    });
  }
  return { lanes, readings, boxes };
}

// ── Stops, written down ───────────────────────────────────────────────────

const stopsFile = () => lokiStateFile("box-stops.json");
const warnsFile = () => lokiStateFile("box-warns.json");
let stops: StoppedLane[] | null = null;
let warns: WarnedLane[] | null = null;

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

function recordStop(tab: string, stop: BoxStop, now: number, filesKept?: boolean): void {
  const row: StoppedLane = {
    tab,
    why: stop.why,
    at: new Date(now).toISOString(),
    ...(stop.heldBytes ? { heldBytes: stop.heldBytes } : {}),
    ...(stop.capBytes ? { capBytes: stop.capBytes } : {}),
    ...(filesKept === undefined ? {} : { filesKept }),
  };
  stops = recentStops([row, ...loadStops()], now);
  try {
    fs.mkdirSync(path.dirname(stopsFile()), { recursive: true });
    fs.writeFileSync(`${stopsFile()}.tmp`, JSON.stringify(stops, null, 2));
    fs.renameSync(`${stopsFile()}.tmp`, stopsFile());
  } catch (e) {
    console.warn(`[box-watch] could not write the stop down: ${(e as Error).message}`);
  }
}

function loadWarns(): WarnedLane[] {
  if (warns) return warns;
  try {
    const raw = JSON.parse(fs.readFileSync(warnsFile(), "utf8")) as unknown;
    warns = Array.isArray(raw) ? (raw as WarnedLane[]) : [];
  } catch {
    warns = [];
  }
  return warns;
}

/** Boxes the runner warned about in the last day, for the heartbeat. */
export function warnedLanes(now = Date.now()): WarnedLane[] {
  return recentWarnings(loadWarns(), now);
}

export function recordWarn(warn: WarnedLane, now: number): void {
  warns = recentWarnings([warn, ...loadWarns()], now);
  try {
    fs.mkdirSync(path.dirname(warnsFile()), { recursive: true });
    fs.writeFileSync(`${warnsFile()}.tmp`, JSON.stringify(warns, null, 2));
    fs.renameSync(`${warnsFile()}.tmp`, warnsFile());
  } catch (e) {
    console.warn(`[box-watch] could not write the warning down: ${(e as Error).message}`);
  }
}

// ── Acting ────────────────────────────────────────────────────────────────

const exec: LaneExec = (cmd, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs }, (error, stdout) =>
      resolve({ ok: !error, stdout: String(stdout ?? "") }),
    );
  });

const GRACE_MS = 2_000;

async function stopBox(stop: BoxStop, now: number): Promise<void> {
  // Looked up again: the census takes seconds, and a box that ended by itself
  // in them was not stopped for its memory (R137.2).
  const box = boxesFromProcesses(readProcesses()).find((b) => b.name === stop.name);
  if (!box) {
    console.log(`[box-watch] ${stop.name} had already ended; not stopped (${stop.why})`);
    return;
  }
  // The reason is written down BEFORE anything is killed. The session's own
  // process exits within the grace below, and that exit used to be recorded
  // first, as a crash; the stop then found no session and was never told.
  const sessionTab = stop.tab && isPtyBacked(stop.tab) ? stop.tab : null;
  // Its uncommitted files are copied first too, while nothing has been killed
  // (R67); briefly, because the machine may be short of memory.
  const copied = sessionTab
    ? snapshotWorktree(sessionTab, ptyDirForTab(sessionTab), SNAPSHOT_URGENT_MS)
    : undefined;
  if (sessionTab && copied) {
    recordStop(sessionTab, stop, now, copied.ok);
    noteSessionEnd(sessionTab, stop.why, true, {
      heldBytes: stop.heldBytes,
      capBytes: stop.capBytes,
      filesKept: copied.ok,
      ...(copied.ok ? { snapshotDir: copied.dir } : { snapshotFailed: copied.reason }),
    });
  } else {
    // A stop that matches no open session is written down too: the 22 Dec
    // 17:21 stop was in no file at all (R134-14).
    recordStop(stop.tab ?? stop.name, stop, now);
  }
  // By pid, the monitor last: it is what reports the exit to podman.
  // SIGTERM first so a CLI can write its handoff; SIGKILL after a short wait.
  const pids = [...box.pids].reverse();
  let told = 0;
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGTERM");
      told += 1;
    } catch {
      /* already gone */
    }
  }
  await new Promise((r) => setTimeout(r, GRACE_MS));
  let killed = 0;
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGKILL");
      killed += 1;
    } catch {
      /* already gone */
    }
  }
  if (sessionTab) {
    // Ends the session like a closed tab: forgotten, its container removed.
    await terminatePty(sessionTab, stop.why, copied).catch((e) =>
      console.warn(`[box-watch] ${sessionTab}: ${e instanceof Error ? e.message : String(e)}`),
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
    `[box-watch] stopped ${stop.name}${stop.tab ? ` (${stop.tab})` : ""}: ${stop.why} (${stop.detail}); ${told} processes asked to stop, ${killed} killed`,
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
  if (!sealedSessions(env)) return;
  const mode = boxWatchMode(env);
  if (mode === "off") return;
  let memory: BoxWatchMemory = BOX_WATCH_START;
  let running = false;
  const savedAt = new Map<string, number>();
  const pass = async () => {
    if (running) return;
    running = true;
    try {
      const now = Date.now();
      const machine = readMachineMemory();
      const capBytes = boxMemoryCapBytes(withFileLimits(env), machine);
      const census = await boxCensus();
      // What each session holds, so a crash can say how full it was.
      for (const r of census.readings) {
        if (r.tab && r.memoryBytes) noteBoxMemory(r.tab, r.memoryBytes, capBytes, now);
      }
      const verdict = watchBoxes({
        boxes: census.readings,
        group: readGroup(),
        memory,
        capBytes,
        now,
        machine,
        builderBytes: readBuilderBytes(),
      });
      memory = verdict.memory;
      for (const r of verdict.refused) {
        console.warn(
          `[box-watch] ignored a reading for ${r.name}${r.tab ? ` (${r.tab})` : ""}: ${(
            r.heldBytes /
            1024 ** 3
          ).toFixed(1)} GB${r.source ? `, ${r.source}` : ""}, but at most ${(
            r.boundBytes /
            1024 ** 3
          ).toFixed(1)} GB is possible`,
        );
      }
      for (const warn of verdict.warnings) {
        const held = (warn.heldBytes / 1024 ** 3).toFixed(1);
        const cap = (warn.capBytes / 1024 ** 3).toFixed(1);
        console.warn(
          `[box-watch] warn ${warn.name}${warn.tab ? ` (${warn.tab})` : ""}: ${warn.why} (${held} GB of ${cap} GB${
            warn.source ? `, ${warn.source}` : ""
          })`,
        );
        const notice = isStopNotice(warn.why);
        // Only a watch that stops sessions may announce one.
        if (notice && mode !== "act") continue;
        if (warn.tab) {
          if (notice) tellSession(warn.tab, stopNoticePrompt(warn));
          // Told while there is still time to save, and not over and over by
          // one that goes up and down around the line (R39).
          else if (mode === "act" && now - (savedAt.get(warn.tab) ?? 0) > SAVE_ASK_EVERY_MS) {
            if (tellSession(warn.tab, nearCapPrompt(warn))) savedAt.set(warn.tab, now);
          }
          recordWarn(
            {
              tab: warn.tab,
              why: warn.why,
              heldBytes: warn.heldBytes,
              capBytes: warn.capBytes,
              at: new Date(now).toISOString(),
            },
            now,
          );
        }
      }
      for (const stop of verdict.stops) {
        if (mode === "log") {
          console.log(`[box-watch] would stop ${stop.name}: ${stop.why} (${stop.detail})`);
          continue;
        }
        await stopBox(stop, now);
      }
      if (mode === "act" && (verdict.stops.length > 0 || verdict.warnings.length > 0)) onStopped();
    } catch (e) {
      console.warn(`[box-watch] pass failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      running = false;
    }
  };
  const startMachine = readMachineMemory();
  const startCap = boxMemoryCapBytes(withFileLimits(env), startMachine);
  console.log(
    `[box-watch] on (${mode}); one box may hold ${(startCap / 1024 ** 3).toFixed(1)} GB`,
  );
  void pass();
  setInterval(() => void pass(), PASS_MS).unref?.();
}
