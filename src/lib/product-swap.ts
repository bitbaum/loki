/**
 * Swap held by each product unit on the shared server (R111).
 * A reading that cannot be taken is unknown, never zero.
 */
import fs from "fs";

export type ProductSwap = {
  unit: string;
  swapMb: number | null;
  source: string;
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
    const swapMb = swapOfPid(pid);
    return {
      unit,
      swapMb,
      source: swapMb === null ? "process swap not read" : `/proc/${pid}/status`,
    };
  });
}

export function swapGrowthFlag(
  rows: readonly ProductSwap[],
  previous: readonly ProductSwap[],
): string | null {
  for (const row of rows) {
    if (row.swapMb === null) continue;
    const before = previous.find((p) => p.unit === row.unit)?.swapMb;
    if (before != null && row.swapMb > before + 200) {
      return `${row.unit} swap grew from ${before} MB to ${row.swapMb} MB.`;
    }
  }
  return null;
}
