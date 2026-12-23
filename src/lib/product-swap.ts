/**
 * Swap held by each product unit on the shared server (R111).
 * A reading that cannot be taken is unknown, never zero.
 */
import fs from "fs";

export type ProductSwap = {
  unit: string;
  swapMb: number | null;
  source: string;
  /** How much more it holds than at the start of the window, when that is
   *  worth telling (R111). Set by the runner, which keeps the readings. */
  grewMb?: number;
};

const UNITS = [
  "substrata-app",
  "solon-app",
  "orangecat-app",
  "heidi-app",
  "causius-app",
  "loki-app",
  "loki-embed",
];

/** The whole service: its children hold swap too, and on a Node server they
 *  hold most of it. Null where the kernel does not say. */
function swapOfService(pid: string, root = "/sys/fs/cgroup"): number | null {
  try {
    const group = fs.readFileSync(`/proc/${pid}/cgroup`, "utf8").match(/^0::(\/.+)$/m)?.[1];
    if (!group?.endsWith(".service")) return null;
    const bytes = Number(fs.readFileSync(`${root}${group}/memory.swap.current`, "utf8").trim());
    return Number.isFinite(bytes) ? Math.round(bytes / 1024 ** 2) : null;
  } catch {
    return null;
  }
}

function swapOfPid(pid: string): number | null {
  try {
    const text = fs.readFileSync(`/proc/${pid}/status`, "utf8");
    const kb = text.match(/^VmSwap:\s+(\d+)\s+kB/m)?.[1];
    if (kb === undefined) return null;
    return Math.round(Number(kb) / 1024);
  } catch {
    return null;
  }
}

/** Best-effort: systemd MainPID, then VmSwap. Missing stays unknown. */
export function readProductSwap(
  units: readonly string[] = UNITS,
  readPid: (unit: string) => string | null = () => null,
): ProductSwap[] {
  return units.map((unit) => {
    const pid = readPid(unit);
    if (!pid) return { unit, swapMb: null, source: "not read" };
    const whole = swapOfService(pid);
    if (whole !== null) return { unit, swapMb: whole, source: "the whole service" };
    const swapMb = swapOfPid(pid);
    return {
      unit,
      swapMb,
      source: swapMb === null ? "process swap not read" : `/proc/${pid}/status`,
    };
  });
}

/** Growth over the window that is worth telling. */
export const SWAP_GROWTH_MB = 200;
/** The window: long enough for a leak to show, short enough to act on. */
export const SWAP_GROWTH_WINDOW_MS = 6 * 60 * 60_000;

/** Marks the products whose swap grew, against an earlier reading of the same
 *  kind: a whole service is never compared with one process. */
export function markSwapGrowth(
  rows: readonly ProductSwap[],
  previous: readonly ProductSwap[],
): ProductSwap[] {
  return rows.map((row) => {
    const before = previous.find((p) => p.unit === row.unit);
    if (row.swapMb === null || before?.swapMb == null) return row;
    if (before.source.startsWith("/proc/") !== row.source.startsWith("/proc/")) return row;
    const grewMb = row.swapMb - before.swapMb;
    return grewMb > SWAP_GROWTH_MB ? { ...row, grewMb } : row;
  });
}

/** The readings of the last window, kept by the runner: each new reading is
 *  compared with the oldest one still inside it. */
export function swapGrowthTracker(): (rows: ProductSwap[], now: number) => ProductSwap[] {
  let kept: { at: number; rows: ProductSwap[] }[] = [];
  return (rows, now) => {
    kept = kept.filter((k) => now - k.at <= SWAP_GROWTH_WINDOW_MS);
    const marked = kept[0] ? markSwapGrowth(rows, kept[0].rows) : rows;
    // One reading every ten minutes is enough to see six hours.
    const last = kept.at(-1);
    if (!last || now - last.at >= 10 * 60_000) kept.push({ at: now, rows });
    return marked;
  };
}
