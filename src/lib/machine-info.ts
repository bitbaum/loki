/**
 * What a machine is, measured by its own runner and sent with each heartbeat
 * (desktop/src/main/pusher.ts → /api/control/runtime-state →
 * runtime_snapshots.machine). Read by the Machines page.
 */
import { sanitizeStoppedLanes, type StoppedLane } from "@/lib/agent-execution/box-watch";

export type MachineGpu = { name: string; memoryMb: number | null };

export type MachineInfo = {
  /** The machine's own name, as the person knows it ("g-latitudee7470"). */
  hostname: string;
  platform: string;
  cpus: number;
  /** One-minute load average; null where the OS has none (Windows). */
  load1: number | null;
  memTotalMb: number;
  memAvailableMb: number;
  gpus: MachineGpu[];
  /**
   * Sessions the runner stopped itself in the last day because their box
   * froze or held too much memory (lib/agent-execution/box-watch). Absent
   * from a runner that does not watch its boxes.
   */
  stopped?: StoppedLane[];
};

const num = (v: unknown, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null;

/** What a runner sent, kept only where it is well-formed; null when unusable. */
export function sanitizeMachineInfo(raw: unknown): MachineInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const hostname = typeof r.hostname === "string" ? r.hostname.slice(0, 80) : "";
  const cpus = num(r.cpus, 4096);
  const memTotalMb = num(r.memTotalMb, 1e8);
  const memAvailableMb = num(r.memAvailableMb, 1e8);
  if (!hostname || cpus === null || memTotalMb === null || memAvailableMb === null) return null;
  const gpus = Array.isArray(r.gpus)
    ? r.gpus
        .slice(0, 16)
        .map((g) => g as Record<string, unknown>)
        .filter((g) => typeof g?.name === "string")
        .map((g) => ({ name: String(g.name).slice(0, 80), memoryMb: num(g.memoryMb, 1e7) }))
    : [];
  return {
    hostname,
    platform: typeof r.platform === "string" ? r.platform.slice(0, 20) : "",
    cpus,
    load1: num(r.load1, 1e5),
    memTotalMb,
    memAvailableMb: Math.min(memAvailableMb, memTotalMb),
    gpus,
    ...(Array.isArray(r.stopped) ? { stopped: sanitizeStoppedLanes(r.stopped) } : {}),
  };
}

/** "8 cores · 16 GB, 9 GB free · RTX 4090 24 GB" — the card's capacity line. */
export function capacityLine(m: MachineInfo): string {
  const gb = (mb: number) => `${Math.round(mb / 1024)} GB`;
  const parts = [
    `${m.cpus} cores`,
    `${gb(m.memTotalMb)}, ${gb(m.memAvailableMb)} free`,
    ...m.gpus.map((g) => (g.memoryMb ? `${g.name} ${gb(g.memoryMb)}` : g.name)),
  ];
  return parts.join(" · ");
}
