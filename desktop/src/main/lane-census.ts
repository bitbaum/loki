/**
 * The runner's admission gate for new lanes (lib/agent-execution/lane-admission):
 * podman's own list of containers and /proc/meminfo, read before any git
 * work, so a request that has to wait costs the shared checkout nothing.
 *
 * Only on the cloud builder's sealed runner (LOKI_EXECUTOR=sandbox with
 * podman). A person's own Fleet Runner keeps its open-tab cap alone.
 * LOKI_LANE_ADMISSION=off turns the gate off without a deploy.
 */
import fs from "fs";
import { execFile } from "child_process";
import {
  admitLane,
  countWorking,
  laneRefusal,
  parseMeminfo,
  parsePodmanPs,
  trackStopping,
  type LaneContainer,
} from "@/lib/agent-execution/lane-admission";
import { ptyKeepReason, ptyLastOutputAt } from "./pty-runtime";

export function laneGateEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return (
    env.LOKI_EXECUTOR === "sandbox" &&
    (env.LOKI_SANDBOX_RUNTIME ?? "").trim() === "podman" &&
    env.LOKI_LANE_ADMISSION !== "off"
  );
}

function podmanPs(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      "podman",
      ["ps", "-a", "--format", "json"],
      { timeout: 8_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => resolve(error ? null : String(stdout)),
    );
  });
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
