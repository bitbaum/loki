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
import { execFile } from "child_process";
import path from "path";
import {
  admitLane,
  laneIsLive,
  largestHolder,
  parseMeminfo,
  parseMemoryPressure,
  reconcileLanes,
  trackStopping,
  type LaneContainer,
} from "@/lib/agent-execution/lane-admission";
import { closeLaneContainer, type LaneExec } from "@/lib/agent-execution/lane-close";
import { boxCensus } from "./box-watch";
import { listPtyTabs, ptyKeepReason, ptyLastOutputAt, terminatePty } from "./pty-runtime";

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
  const verdict = admitLane({
    lanes,
    stoppingSince,
    session: { lastOutputAt: ptyLastOutputAt, kept: (t) => Boolean(ptyKeepReason(t)) },
    memory,
    now,
  });
  if (verdict.admit) return null;
  if (!quiet) console.log(`[lane-admission] ${tab} waits: ${verdict.reason} (${verdict.detail})`);
  const holder = verdict.reason === "low-memory" ? largestHolder(lastReadings) : undefined;
  return { reason: verdict.reason, detail: verdict.detail, ...(holder ? { holder } : {}) };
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
          const runtimeDir = env.XDG_RUNTIME_DIR;
          const r = await closeLaneContainer(a.name, {
            exec,
            runscRoot:
              env.LOKI_SANDBOX_OCI_RUNTIME === "runsc" && runtimeDir
                ? path.join(runtimeDir, "runsc")
                : null,
          });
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
