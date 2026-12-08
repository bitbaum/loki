/**
 * The runner's admission gate for new lanes (lib/agent-execution/lane-admission):
 * podman's own list of containers and /proc/meminfo, read before any git
 * work, so a request that has to wait costs the shared checkout nothing.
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
  countWorking,
  laneRefusal,
  parseMeminfo,
  parsePodmanPs,
  reconcileLanes,
  trackStopping,
  type LaneContainer,
} from "@/lib/agent-execution/lane-admission";
import { closeLaneContainer, type LaneExec } from "@/lib/agent-execution/lane-close";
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

async function podmanPs(): Promise<string | null> {
  const r = await exec("podman", ["ps", "-a", "--format", "json"], 8_000);
  return r.ok ? r.stdout : null;
}

let stoppingSince = new Map<string, number>();

/** The lanes podman knows, for the gate and (later) the reconcile. */
export async function laneCensus(now = Date.now()): Promise<LaneContainer[] | null> {
  const json = await podmanPs();
  const lanes = json === null ? null : parsePodmanPs(json);
  if (lanes) stoppingSince = trackStopping(stoppingSince, lanes, now);
  return lanes;
}

/**
 * Null when a new lane for `tab` may start now, else the refusal the queue
 * holds the command on. A tab that already has a running container is not a
 * new lane.
 */
export async function laneAdmission(tab: string): Promise<string | null> {
  if (!laneGateEnabled()) return null;
  const now = Date.now();
  const lanes = await laneCensus(now);
  if (lanes?.some((l) => l.state === "running" && l.tab?.toLowerCase() === tab.toLowerCase())) {
    return null;
  }
  let memory = null;
  try {
    memory = parseMeminfo(fs.readFileSync("/proc/meminfo", "utf8"));
  } catch {
    /* not Linux: no memory guard */
  }
  const working = lanes
    ? countWorking(
        lanes,
        {
          lastOutputAt: ptyLastOutputAt,
          kept: (t) => Boolean(ptyKeepReason(t)),
        },
        now,
      )
    : 0;
  const verdict = admitLane({ lanes, stoppingSince, working, memory, now });
  if (verdict.admit) return null;
  console.log(`[lane-admission] ${tab} waits: ${verdict.reason} (${verdict.detail})`);
  return laneRefusal(verdict);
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
        console.warn("[lane-reaper] podman did not answer; nothing reconciled");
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
          await terminatePty(a.tab).catch(() => undefined);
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
