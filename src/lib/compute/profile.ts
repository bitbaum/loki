/**
 * A machine as placement reads it (lib/compute/placement), made from the one
 * status model (lib/status/model): redesign PRD 7.11, items R12.5 and R12.7.
 * Nothing is read here and nothing is filled in: what the machine did not
 * report stays null, and placement drops the machine for exactly that.
 *
 * Today every machine in the status model is the account's own. No owner's
 * rule can be set yet, and today's runner cannot bring software with a job
 * (the PRD's default once it can), so no software may be added; every kind
 * of job is allowed on an own machine; power is not measured; nothing has a
 * price.
 */
import { MACHINE_THRESHOLDS as T } from "@/config/machine-thresholds";
import { RUNNER_OFFLINE_THRESHOLD_MS } from "@/lib/constants/runner";
import { softwareInstalled } from "@/lib/machines/software";
import type { MachineStatus } from "@/lib/status/model";
import type { MachineProfile } from "./placement";

const MB = 1024 * 1024;

export function profileOf(m: MachineStatus): MachineProfile {
  const cloud = m.channel === "cloud";
  const lastSeen = m.lastSeen ? Date.parse(m.lastSeen) : null;
  // AI tools are software too: one that is installed, signed in and working
  // counts as there, under its own id ("claude", "codex").
  const aiTools = Object.fromEntries((m.aiTools ?? []).map((t) => [t.id, t.state === "ready"]));
  return {
    id: m.channel,
    name: m.name ?? "A machine with no name",
    tier: "own",
    cloud,
    heartbeatAt: lastSeen,
    // So that "has not reported lately" here is the status model's "off".
    heartbeatIntervalMs: RUNNER_OFFLINE_THRESHOLD_MS / T.staleHeartbeatIntervals,
    alwaysOn: cloud ? true : null,
    chip: null,
    cores: m.cores,
    load1: m.load1,
    memoryTotalBytes: m.memoryTotalMb === null ? null : m.memoryTotalMb * MB,
    memoryFreeBytes: m.memoryFreeMb === null ? null : m.memoryFreeMb * MB,
    diskTotalBytes: m.disk?.totalBytes ?? null,
    diskFreeBytes: m.disk?.freeBytes ?? null,
    swapTotalBytes: m.swap?.totalBytes ?? null,
    swapUsedBytes: m.swap?.usedBytes ?? null,
    gpuMemoryBytes: m.gpuMemoryBytes,
    ownerUsing: null,
    software:
      m.software === null && m.aiTools === null
        ? null
        : { ...softwareInstalled(m.software), ...aiTools },
    // Not the default rule: nothing can bring a package with a job yet.
    installs: "none",
    allows: null,
    secretsAllowed: true,
    powerScore: null,
    pricePerHour: null,
    freeSlots: null,
  };
}
