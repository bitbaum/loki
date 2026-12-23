/**
 * A runner's limits, from the machine's own config (Node only). One loader for
 * admission, the session memory cap and the capacity snapshot, so they cannot
 * disagree.
 *
 * Precedence, per limit: environment (which includes what a person set on
 * Compute, desktop/src/main/runner-limits) > limits file > built-in default.
 * File: LOKI_RUNNER_LIMITS_FILE, else /etc/loki-runner/limits.json
 * (infra/loki-runner/limits.example.json).
 */
import { readFileSync } from "node:fs";
import { MACHINE_THRESHOLDS } from "@/config/machine-thresholds";
import { BOX_MEMORY_MAX_DEFAULT_BYTES, parseMemorySize } from "@/lib/agent-execution/box-watch";
import { laneLimits, laneMemoryLimits } from "@/lib/agent-execution/lane-admission";
import { MACHINE_KINDS, type MachineKind } from "./codes";

export const RUNNER_LIMITS_FILE_DEFAULT = "/etc/loki-runner/limits.json";

export type LimitsFile = {
  max_lanes: number;
  max_swap_pct: number;
  min_mem_avail_mb: number;
  lane_mem_limit_mb: number;
  opt_in?: boolean;
  kind?: MachineKind;
};

type Env = Record<string, string | undefined>;

/** The file's content, or null when it does not have the shape. */
export function parseLimitsFile(text: string): LimitsFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const positive = (v: unknown): v is number =>
    typeof v === "number" && Number.isFinite(v) && v > 0;
  if (
    !positive(r.max_lanes) ||
    !Number.isInteger(r.max_lanes) ||
    !positive(r.max_swap_pct) ||
    r.max_swap_pct > 100 ||
    !positive(r.min_mem_avail_mb) ||
    !positive(r.lane_mem_limit_mb) ||
    (r.opt_in !== undefined && typeof r.opt_in !== "boolean") ||
    (r.kind !== undefined && !(MACHINE_KINDS as readonly unknown[]).includes(r.kind))
  ) {
    return null;
  }
  return {
    max_lanes: r.max_lanes,
    max_swap_pct: r.max_swap_pct,
    min_mem_avail_mb: r.min_mem_avail_mb,
    lane_mem_limit_mb: r.lane_mem_limit_mb,
    ...(typeof r.opt_in === "boolean" ? { opt_in: r.opt_in } : {}),
    ...(r.kind !== undefined ? { kind: r.kind as MachineKind } : {}),
  };
}

const complained = new Set<string>();

export function readLimitsFile(env: Env = process.env): LimitsFile | null {
  const path = env.LOKI_RUNNER_LIMITS_FILE?.trim() || RUNNER_LIMITS_FILE_DEFAULT;
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") complain(path, "cannot be read");
    return null;
  }
  const parsed = parseLimitsFile(text);
  if (!parsed) complain(path, "is not a valid limits file");
  return parsed;
}

function complain(path: string, what: string): void {
  if (complained.has(path)) return;
  complained.add(path);
  console.warn(`[limits] ${path} ${what}; using the built-in limits`);
}

/**
 * The environment with the file's limits filled in where nothing is set: what
 * laneLimits, laneMemoryLimits and boxMemoryCapBytes are given.
 */
export function withFileLimits(env: Env = process.env, file = readLimitsFile(env)): Env {
  if (!file) return env;
  return {
    ...env,
    LOKI_LANES_WORKING_MAX: env.LOKI_LANES_WORKING_MAX ?? String(file.max_lanes),
    LOKI_LANE_MIN_MEMORY_MB: env.LOKI_LANE_MIN_MEMORY_MB ?? String(file.min_mem_avail_mb),
    LOKI_BOX_MEMORY_MAX: env.LOKI_BOX_MEMORY_MAX ?? `${file.lane_mem_limit_mb}m`,
  };
}

export function loadRunnerLimits(env: Env = process.env) {
  const file = readLimitsFile(env);
  const merged = withFileLimits(env, file);
  const swap = Number(env.LOKI_LANE_MAX_SWAP_PERCENT);
  const MB = 1024 ** 2;
  return {
    env: merged,
    source: file ? ("file" as const) : ("default" as const),
    optIn: file?.opt_in,
    kind: file?.kind,
    limits: {
      max_lanes: laneLimits(merged).workingMax,
      // Reported only: admission does not hold a session for swap (R134).
      max_swap_pct:
        swap > 0 && swap <= 100
          ? swap
          : (file?.max_swap_pct ?? MACHINE_THRESHOLDS.swap.highUsed * 100),
      min_mem_avail_mb: Math.round(laneMemoryLimits(merged).minAvailableBytes / MB),
      lane_mem_limit_mb: Math.round(
        (parseMemorySize(merged.LOKI_BOX_MEMORY_MAX) ?? BOX_MEMORY_MAX_DEFAULT_BYTES) / MB,
      ),
    },
  };
}

/**
 * Whether this machine takes queued work, and what it is. A server is opted in
 * unless its file says no; a person's own computer only when its file says yes.
 */
export function machineConsent(input: { optIn?: boolean; kind?: MachineKind; server: boolean }): {
  kind: MachineKind;
  optIn: boolean;
} {
  const kind = input.kind ?? (input.server ? "server" : "laptop");
  return { kind, optIn: input.optIn ?? input.server };
}
