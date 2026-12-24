/**
 * The runner's admission gate for new lanes (lib/agent-execution/lane-admission):
 * the lane containers and /proc/meminfo, read before any git work, so a
 * request that has to wait costs the shared checkout nothing.
 *
 * The containers are counted one lookup each (./box-watch boxCensus), not
 * with `podman ps`: on 10 Dec 2026 one frozen box made `podman ps` hang, so
 * the census said nothing about any lane and nothing new could start.
 *
 * Only on the cloud builder's sealed runner (LOKI_EXECUTOR=sandbox with
 * podman). A person's own Loki Desktop keeps its open-tab cap alone.
 * LOKI_LANE_ADMISSION=off turns the gate off without a deploy.
 */
import fs from "fs";
import os from "os";
import { execFile, execFileSync } from "child_process";
import path from "path";
import {
  admitLane,
  laneLimits,
  laneMemoryLimits,
  laneOccupancy,
  type AdmissionVerdict,
  laneIsLive,
  largestHolder,
  parseMeminfo,
  parseMemoryPressure,
  reconcileLanes,
  trackStopping,
  type LaneContainer,
} from "@/lib/agent-execution/lane-admission";
import { closeLaneContainer, type LaneExec } from "@/lib/agent-execution/lane-close";
import {
  helperServices,
  planRemedy,
  remedyLine,
  type MemoryRemedy,
} from "@/lib/agent-execution/memory-remedy";
import { readProductSwap } from "@/lib/product-swap";
import { withFileLimits } from "@/lib/capacity/limits-file";
import { boxCensus } from "./box-watch";
import {
  listPtyTabs,
  openAgentSessions,
  ptyKeepReason,
  ptyLastOutputAt,
  terminatePty,
} from "./pty-runtime";

export function laneGateEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return (
    env.LOKI_EXECUTOR === "sandbox" &&
    (env.LOKI_SANDBOX_RUNTIME ?? "").trim() === "podman" &&
    env.LOKI_LANE_ADMISSION !== "off"
  );
}

const exec: LaneExec = (cmd, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) =>
      resolve({ ok: !error, stdout: String(stdout ?? "") }),
    );
  });

let stoppingSince = new Map<string, number>();
/** What each box held at the last count: who to name when a launch waits for memory. */
let lastReadings: Awaited<ReturnType<typeof boxCensus>>["readings"] = [];

/** The lane containers, for the gate and the reconcile. Null when it could not be read. */
export async function laneCensus(now = Date.now()): Promise<LaneContainer[] | null> {
  let lanes: LaneContainer[] | null = null;
  try {
    const census = await boxCensus();
    lanes = census.lanes;
    lastReadings = census.readings;
  } catch (e) {
    console.warn(`[lane-census] failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (lanes) stoppingSince = trackStopping(stoppingSince, lanes, now);
  return lanes;
}

/** Who a session's container is doing what for, as admission reads it. */
const sessionActivity = {
  lastOutputAt: ptyLastOutputAt,
  // Changed files keep a session open but do not make an idle one busy: it
  // held its place for as long as it had anything uncommitted (R31).
  kept: (t: string) => Boolean(ptyKeepReason(t, { withWork: false })),
};

/** admitLane on this machine's readings and limits: the one verdict. */
function judge(lanes: LaneContainer[] | null, now: number): AdmissionVerdict {
  let memory = null;
  try {
    memory = parseMeminfo(fs.readFileSync("/proc/meminfo", "utf8"));
    if (memory) {
      try {
        memory = {
          ...memory,
          psiSomeAvg10: parseMemoryPressure(fs.readFileSync("/proc/pressure/memory", "utf8")),
        };
      } catch {
        /* no PSI on this kernel */
      }
    }
  } catch {
    /* not Linux: no memory guard */
  }
  let disk = null;
  try {
    const st = fs.statfsSync(os.homedir());
    disk = { totalBytes: st.blocks * st.bsize, freeBytes: st.bavail * st.bsize };
  } catch {
    /* not reported: no guard */
  }
  const env = withFileLimits();
  return admitLane({
    lanes,
    disk,
    stoppingSince,
    session: sessionActivity,
    memory,
    now,
    limits: laneLimits(env),
    memoryLimits: laneMemoryLimits(env),
  });
}

/**
 * For the capacity snapshot: would a new session start here, and how many are
 * working. A runner without the gate holds nothing back, and says so.
 */
export async function laneStanding(
  now = Date.now(),
): Promise<{ verdict: AdmissionVerdict; working: number }> {
  const gated = laneGateEnabled();
  const lanes: LaneContainer[] | null = gated
    ? await laneCensus(now)
    : openAgentSessions().map((s) => ({
        name: s.tab,
        id: s.tab,
        state: "running" as const,
        startedAt: s.startedAt,
        tab: s.tab,
      }));
  return {
    verdict: gated ? judge(lanes, now) : { admit: true },
    working: lanes
      ? laneOccupancy(lanes, sessionActivity, now).working
      : openAgentSessions().length,
  };
}

/**
 * Null when a new lane for `tab` may start now, else the refusal the queue
 * holds the command on. A tab that already has a running container is not a
 * new lane.
 */
export async function laneAdmission(tab: string, quiet = false): Promise<import("@/lib/execution-status").LaneHold | null> {
  if (!laneGateEnabled()) return null;
  const now = Date.now();
  const lanes = await laneCensus(now);
  if (lanes?.some((l) => laneIsLive(l) && l.tab?.toLowerCase() === tab.toLowerCase())) {
    return null;
  }
  const verdict = judge(lanes, now);
  if (verdict.admit) return null;
  if (!quiet) console.log(`[lane-admission] ${tab} waits: ${verdict.reason} (${verdict.detail})`);
  const holder = verdict.reason === "low-memory" ? largestHolder(lastReadings) : undefined;
  const hold = { reason: verdict.reason, detail: verdict.detail, ...(holder ? { holder } : {}), ...(verdict.holding?.length ? { holding: verdict.holding } : {}) };
  if (!quiet) void remedyMemory(hold, lanes ?? [], now);
  return hold;
}

let lastRemedy: MemoryRemedy | null = null;
let remedying = false;

/** The last thing the runner did itself to free memory, for the heartbeat. */
export function memoryRemedy(): { memoryRemedy?: MemoryRemedy } {
  return lastRemedy ? { memoryRemedy: lastRemedy } : {};
}

/** A start waits for memory: first free what Loki itself holds (R76). The
 *  start is tried again within a minute and finds the place. */
async function remedyMemory(
  hold: import("@/lib/execution-status").LaneHold,
  lanes: LaneContainer[],
  now: number,
): Promise<void> {
  if (remedying) return;
  const mainPid = (unit: string) => {
    try {
      const args = ["show", "-p", "MainPID", "--value", unit];
      const pid = execFileSync("systemctl", args, { timeout: 2000, encoding: "utf8" }).trim();
      return pid && pid !== "0" ? pid : null;
    } catch {
      return null;
    }
  };
  const lastAt = lastRemedy ? Date.parse(lastRemedy.at) : null;
  // The cheap question first: the helpers are looked at only when it is due.
  if (!planRemedy({ hold, lastAt, now, helpers: [] })) return;
  const plan = planRemedy({
    hold,
    lastAt,
    now,
    helpers: readProductSwap(helperServices(), mainPid),
  });
  if (!plan) return;
  remedying = true;
  try {
    const done = { closed: 0, restarted: [] as string[], refused: [] as string[] };
    for (const a of reconcileLanes({ lanes, sessionTabs: listPtyTabs(), stoppingSince, now })) {
      if (a.kind === "close" && (await closeLane(a.name)).gone) done.closed++;
    }
    for (const unit of plan.restart) {
      const r = await exec("systemctl", ["restart", "--no-ask-password", unit], 30_000);
      (r.ok ? done.restarted : done.refused).push(unit);
    }
    lastRemedy = { at: new Date(now).toISOString(), line: remedyLine(done) };
    console.log(`[memory-remedy] ${lastRemedy.line}`);
  } catch (e) {
    console.warn(`[memory-remedy] ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    remedying = false;
  }
}

function closeLane(name: string, env: Record<string, string | undefined> = process.env) {
  const runtimeDir = env.XDG_RUNTIME_DIR;
  return closeLaneContainer(name, {
    exec,
    runscRoot:
      env.LOKI_SANDBOX_OCI_RUNTIME === "runsc" && runtimeDir
        ? path.join(runtimeDir, "runsc")
        : null,
  });
}

let lastHold: { at: number; hold: import("@/lib/execution-status").LaneHold | null } | null = null;
/** Would a new session start here now? Counted at most once a minute, for the
 *  heartbeat; absent where nothing holds sessions back. */
export async function newSessionHold(
  now = Date.now(),
): Promise<{ newSessionHold?: import("@/lib/execution-status").LaneHold | null }> {
  if (!laneGateEnabled()) return {};
  if (!lastHold || now - lastHold.at > 55_000) {
    lastHold = { at: now, hold: await laneAdmission("a new session", true) };
  }
  return { newSessionHold: lastHold.hold };
}

/**
 * Once a minute (and once at start): podman's containers against the
 * runner's sessions (lib/agent-execution/lane-admission reconcileLanes).
 * LOKI_LANE_REAPER=log (the default) only says what it would do, one line
 * each; "act" closes stuck, exited and orphaned containers and forgets
 * sessions with no container; "off" stops it.
 */
export function startLaneReconcile(env: Record<string, string | undefined> = process.env): void {
  if (!laneGateEnabled(env)) return;
  const mode = (env.LOKI_LANE_REAPER ?? "log").trim();
  if (mode === "off") return;
  const act = mode === "act";
  let running = false;
  const pass = async () => {
    if (running) return;
    running = true;
    try {
      const now = Date.now();
      const lanes = await laneCensus(now);
      if (!lanes) {
        console.warn("[lane-reaper] the lane census failed; nothing reconciled");
        return;
      }
      for (const a of reconcileLanes({ lanes, sessionTabs: listPtyTabs(), stoppingSince, now })) {
        const what = a.kind === "close" ? `close ${a.name}` : `forget tab ${a.tab}`;
        if (!act) {
          console.log(`[lane-reaper] would ${what} (${a.why})`);
          continue;
        }
        if (a.kind === "close") {
          const r = await closeLane(a.name, env);
          console.log(
            `[lane-reaper] ${r.gone ? "closed" : "STUCK"} ${a.name} (${a.why}): ${r.steps.join(" → ")}`,
          );
        } else {
          const { recordSessionEnd } = await import("./session-ends");
          recordSessionEnd({ tab: a.tab, why: "reaper", wasWorking: true });
          await terminatePty(a.tab, "reaper").catch(() => undefined);
          console.log(`[lane-reaper] forgot tab ${a.tab} (${a.why})`);
        }
      }
    } finally {
      running = false;
    }
  };
  void pass();
  setInterval(() => void pass(), 60_000).unref?.();
}
