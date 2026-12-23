/** Capacity snapshot v1 from readings already taken. Pure. */
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { toolQuotaOf } from "@/lib/agents/tool-limits";
import { looksLikeAgentQuotaIssue } from "@/lib/agent-resolution";
import type { MachineInfo } from "@/lib/machine-info";
import type { AdmissionVerdict } from "@/lib/agent-execution/lane-admission";
import type { EngineState, MachineKind } from "./codes";
import { computeAdmit } from "./admit";
import type { CapacitySnapshot } from "./schema";

/** A tool with this share or less left is "limited". */
export const ENGINE_LIMITED_REMAINING = 0.1;

export function engineStates(
  inventory: readonly ProviderInventoryEntry[],
  now: number,
): CapacitySnapshot["engines"] {
  const out: CapacitySnapshot["engines"] = {};
  for (const e of inventory) {
    if (e.kind !== "cli") continue;
    out[e.id] = engineState(e, now);
  }
  return out;
}

function engineState(
  e: ProviderInventoryEntry,
  now: number,
): { state: EngineState; source: string } {
  if (!e.installed || e.disabled) {
    return { state: "missing", source: e.disabled ? "switched off" : "not installed" };
  }
  if (e.auth === "none") return { state: "out", source: "no login" };
  const quota = toolQuotaOf(e, now);
  if (quota?.out) return { state: "out", source: quota.source.slice(0, 160) };
  if (e.probe && !e.probe.ok) {
    return looksLikeAgentQuotaIssue(e.probe.detail)
      ? { state: "out", source: "probe: quota" }
      : { state: "out", source: "probe failed" };
  }
  if (quota && quota.remaining !== null && quota.remaining <= ENGINE_LIMITED_REMAINING) {
    return { state: "limited", source: quota.source.slice(0, 160) };
  }
  return { state: "ok", source: e.probe ? "probe" : "installed, not probed" };
}

export type CapacityReadings = {
  machineId: string;
  kind: MachineKind;
  optIn: boolean;
  now: number;
  limits: CapacitySnapshot["limits"];
  limitsSource: CapacitySnapshot["limits_source"];
  verdict: AdmissionVerdict;
  working: number;
  queuedHere: number | null;
  machine: MachineInfo;
  /** Undefined: the tools have not been looked at. */
  inventory?: readonly ProviderInventoryEntry[];
  heavyLock: { tab: string | null; since: string } | null;
  laneMemory: { tab: string; heldBytes: number; capBytes: number }[];
};

export function buildCapacity(r: CapacityReadings): CapacitySnapshot {
  const m = r.machine;
  const MB = 1024 ** 2;
  const share = (total: number | undefined, free: number | undefined) =>
    total === undefined || free === undefined
      ? null
      : total === 0
        ? 0
        : Math.round(((total - free) / total) * 1000) / 10;
  const engines = r.inventory ? engineStates(r.inventory, r.now) : undefined;
  return {
    v: 1,
    machine_id: r.machineId,
    label: m.hostname.slice(0, 160),
    kind: r.kind,
    owner_consent: r.optIn,
    ts: new Date(r.now).toISOString(),
    lanes: { working: r.working, max: r.limits.max_lanes, queued_here: r.queuedHere },
    admit: computeAdmit({ optIn: r.optIn, verdict: r.verdict, engines }),
    limits: r.limits,
    limits_source: r.limitsSource,
    mem: { total_mb: m.memTotalMb, avail_mb: m.memAvailableMb },
    swap: { total_mb: m.swapTotalMb ?? null, used_pct: share(m.swapTotalMb, m.swapFreeMb) },
    disk: {
      free_gb: m.diskFreeMb === undefined ? null : Math.round((m.diskFreeMb / 1024) * 10) / 10,
      used_pct: share(m.diskTotalMb, m.diskFreeMb),
    },
    cpu: { cores: m.cpus, load1: m.load1 },
    // The runner lists no card both when there is none and when it cannot look.
    gpu: m.gpus.length
      ? m.gpus.map((g) => ({
          name: g.name.slice(0, 160),
          vram_mb: g.memoryMb,
          free_mb:
            g.memoryMb !== null && g.memoryUsedMb != null
              ? Math.max(0, g.memoryMb - g.memoryUsedMb)
              : null,
        }))
      : null,
    engines: engines ?? {},
    heavy_lock: r.heavyLock
      ? { tab: (r.heavyLock.tab ?? "unknown").slice(0, 160), since: r.heavyLock.since }
      : null,
    lane_mem: r.laneMemory.slice(0, 100).map((l) => ({
      tab: l.tab.slice(0, 160),
      // The runner does not keep which run a session serves.
      run_id: null,
      rss_mb: Math.round(l.heldBytes / MB),
      limit_mb: Math.round(l.capBytes / MB),
    })),
  };
}
