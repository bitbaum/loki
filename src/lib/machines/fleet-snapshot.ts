/**
 * Unified fleet view of every device on an account (laptops, Tlonix computers,
 * always-on Hetzner servers, Loki Cloud) — online/offline status, live capacity,
 * AI tools & limits, Zellij sessions, open agent tabs, and proactive low-capacity
 * offload advice. Consumed by Loki's MCP server (`loki_machines`) so Tlonix OS
 * and external agents see the exact same live truth as Loki Compute.
 */
import { APP_URL } from "@/config/brand";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import { listMachines } from "@/db/queries/machines";
import { getExecutionAccess } from "@/lib/execution-access";
import { isOperatorId } from "@/lib/auth/operator";
import { systemNameOf } from "@/lib/machines/about";
import { knownMachines, mainMachine } from "@/lib/machines/identity";
import { isServerMachine } from "@/lib/machines/names";
import { machineReach, type ReachPart } from "@/lib/machines/reach";
import {
  offloadRecommendations,
  type OffloadAdvice,
  type OffloadMachine,
} from "@/lib/machines/offload";
import { aiToolName } from "@/lib/prd-build/tool-name";
import { isShellTab } from "@/lib/shell-session";
import {
  summarizeExternalSessions,
  type ExternalSessionSummary,
} from "@/lib/agents/session-census";
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";

export type { ExternalSessionSummary };

export type FleetToolSummary = {
  id: string;
  label: string;
  ready: boolean;
  status: string;
  plan?: string | null;
  limitNote?: string | null;
};

export type FleetDeviceSummary = {
  id: string;
  machineId: string | null;
  channel: "cloud" | "local";
  name: string;
  kind: "laptop" | "server" | "cloud";
  online: boolean;
  alwaysOn: boolean;
  lastSeenAt: string | null;
  cpus: number | null;
  load1: number | null;
  memTotalGb: number | null;
  memFreeGb: number | null;
  diskTotalGb: number | null;
  diskFreeGb: number | null;
  gpus: string[];
  openTabs: string[];
  zellijSessions: string[];
  externalSessions: ExternalSessionSummary[];
  tools: FleetToolSummary[];
  terminalUrl: string;
  offload: OffloadAdvice | null;
  /** The version of Loki Desktop or of the agent there, when it said one. */
  version?: string | null;
  /**
   * What can be done with it from another device, part by part, as the
   * computer's own page shows it (lib/machines/reach). Null for one that is
   * off; absent for Loki Cloud.
   */
  reach?: ReachPart[] | null;
};

const toGb = (mb: number | null | undefined): number | null =>
  typeof mb === "number" && Number.isFinite(mb) ? Math.round((mb / 1024) * 10) / 10 : null;

function summarizeTools(
  inventory: readonly ProviderInventoryEntry[] | null | undefined,
): FleetToolSummary[] {
  if (!inventory?.length) return [];
  return inventory.map((entry) => {
    const label = aiToolName(entry.id) ?? entry.id;
    const ready = entry.installed && (entry.probe?.ok === true || entry.auth !== "none");
    const windows = entry.limits?.windows ?? [];
    const hitLimit = windows.some((w) => w.used >= 1);
    const tightest = windows.reduce<number | null>(
      (max, w) => (max === null || w.used > max ? w.used : max),
      null,
    );
    const status = !entry.installed
      ? "not installed"
      : hitLimit
        ? "out of allowance"
        : ready
          ? "ready"
          : "signed out";
    const limitNote =
      tightest !== null ? `${Math.max(0, Math.round((1 - tightest) * 100))}% left` : null;
    return {
      id: entry.id,
      label,
      ready: ready && !hitLimit,
      status,
      plan: entry.limits?.plan ?? entry.plan ?? null,
      limitNote,
    };
  });
}

function terminalUrlFor(channel: "cloud" | "local", machineId: string | null): string {
  const base = `${APP_URL.replace(/\/+$/, "")}/terminal`;
  if (channel === "cloud") return `${base}?source=cloud`;
  if (machineId) return `${base}?source=machine&machine=${encodeURIComponent(machineId)}`;
  return `${base}?source=machine`;
}

export async function readFleetDevices(
  userId: string,
  now = Date.now(),
): Promise<FleetDeviceSummary[]> {
  const [snapshots, presence, access, allRows] = await Promise.all([
    getRuntimeSnapshots(userId).catch(() => []),
    getBuilderPresence(userId).catch(() => ({ cloud: false, local: false, any: false })),
    getExecutionAccess(userId).catch(() => null),
    listMachines(userId).catch(() => []),
  ]);

  const operator = isOperatorId(userId);
  const localRows = allRows.filter((r) => r.channel === "local");
  const known = knownMachines(localRows, now);
  const localSnap = snapshots.find((s) => s.channel === "local");
  const cloudSnap = snapshots.find((s) => s.channel === "cloud");
  const mainRow = localSnap
    ? mainMachine(known, {
        hostname: localSnap.machine?.hostname ?? null,
        id: localSnap.machine?.capacity?.machine_id,
      })
    : null;

  const raw: Array<{
    summary: Omit<FleetDeviceSummary, "offload">;
    offloadInput: OffloadMachine;
  }> = [];

  for (const m of known) {
    const row = localRows.find((r) => r.machineId === m.id);
    if (!row) continue;
    const isMain = mainRow?.id === m.id;
    const server = isServerMachine(row);
    const info = (isMain ? localSnap?.machine : null) ?? row.info ?? null;
    const toolsInv = (isMain ? localSnap?.providerInventory : null) ?? row.aiTools ?? null;
    const tools = summarizeTools(toolsInv);
    const openTabs = ((isMain ? localSnap?.openTabs : null) ?? info?.openTabs ?? []).filter(
      (t) => !isShellTab(t),
    );
    const online = isMain ? Boolean(presence.local || m.online) : m.online;
    const name = row.displayName ?? m.name;
    const machineId = m.legacy ? null : m.id;
    // As the computers' page reads it: the one that spoke last from its live
    // report, another one from its own record.
    const version =
      ((isMain ? localSnap?.runnerVersion : null) ?? row.runnerVersion)?.replace(/^box-/, "") ??
      null;

    raw.push({
      summary: {
        id: m.id,
        machineId,
        channel: "local",
        name,
        kind: server ? "server" : "laptop",
        online,
        alwaysOn: server,
        lastSeenAt: row.lastSeenAt.toISOString(),
        cpus: info?.cpus ?? null,
        load1: info?.load1 ?? null,
        memTotalGb: toGb(info?.memTotalMb),
        memFreeGb: toGb(info?.memAvailableMb),
        diskTotalGb: toGb(info?.diskTotalMb),
        diskFreeGb: toGb(info?.diskFreeMb),
        gpus: info?.gpus?.map((g) => g.name) ?? [],
        openTabs,
        zellijSessions: info?.zellijSessions ?? [],
        externalSessions: summarizeExternalSessions(
          info?.sessions?.sessions,
          openTabs,
          info?.zellijSessions ?? [],
          aiToolName,
        ),
        tools,
        terminalUrl: terminalUrlFor("local", machineId),
        version,
        // The rules of the computer's own page, fed as that page feeds them.
        // On is this list's own word for it, so that a line never says
        // online and ready for a computer the same line calls offline.
        reach: machineReach({
          name,
          online,
          // Connected: the one that spoke last while Loki's live link to a
          // computer is up, another one while its own reports keep arriving.
          takesWork: isMain ? Boolean(presence.local) : online,
          version,
          screen: info?.screen,
          osName: systemNameOf(row.profile ?? row.info?.profile ?? {}, row.info),
          headless: server,
          ...(m.legacy
            ? {}
            : { allowViewAway: row.allowViewAway, allowControlAway: row.allowControlAway }),
        }),
      },
      offloadInput: {
        id: m.id,
        machineId,
        channel: "local",
        name,
        online,
        server,
        alwaysOn: server,
        cpus: info?.cpus ?? null,
        load1: info?.load1 ?? null,
        memTotalMb: info?.memTotalMb ?? null,
        memAvailableMb: info?.memAvailableMb ?? null,
        swapTotalMb: info?.swapTotalMb ?? null,
        swapFreeMb: info?.swapFreeMb ?? null,
        diskTotalMb: info?.diskTotalMb ?? null,
        diskFreeMb: info?.diskFreeMb ?? null,
        workingSessions: info?.capacity?.lanes.working ?? openTabs.length,
        workingMax: info?.runnerLimits?.workingMax ?? null,
        newSessionHold: Boolean(info?.newSessionHold),
        readyTools: tools.filter((t) => t.ready).map((t) => t.id),
      },
    });
  }

  if (cloudSnap && (operator || access?.cloudBuilderAllowed)) {
    const info = cloudSnap.machine ?? null;
    const tools = summarizeTools(cloudSnap.providerInventory);
    const openTabs = (cloudSnap.openTabs ?? []).filter((t) => !isShellTab(t));
    const online = Boolean(presence.cloud);
    const cloudRow = allRows.find((r) => r.channel === "cloud");
    const name = cloudRow?.displayName ?? "Loki Cloud";
    raw.push({
      summary: {
        id: "cloud",
        machineId: null,
        channel: "cloud",
        name,
        kind: "cloud",
        online,
        alwaysOn: true,
        lastSeenAt: cloudSnap.observedAt ? cloudSnap.observedAt.toISOString() : null,
        cpus: operator ? (info?.cpus ?? null) : null,
        load1: operator ? (info?.load1 ?? null) : null,
        memTotalGb: operator ? toGb(info?.memTotalMb) : null,
        memFreeGb: operator ? toGb(info?.memAvailableMb) : null,
        diskTotalGb: operator ? toGb(info?.diskTotalMb) : null,
        diskFreeGb: operator ? toGb(info?.diskFreeMb) : null,
        gpus: operator ? (info?.gpus?.map((g) => g.name) ?? []) : [],
        openTabs,
        zellijSessions: operator ? (info?.zellijSessions ?? []) : [],
        externalSessions: operator
          ? summarizeExternalSessions(
              info?.sessions?.sessions,
              openTabs,
              info?.zellijSessions ?? [],
              aiToolName,
            )
          : [],
        tools,
        terminalUrl: terminalUrlFor("cloud", null),
      },
      offloadInput: {
        id: "cloud",
        machineId: null,
        channel: "cloud",
        name,
        online,
        server: true,
        alwaysOn: true,
        cpus: info?.cpus ?? null,
        load1: info?.load1 ?? null,
        memTotalMb: info?.memTotalMb ?? null,
        memAvailableMb: info?.memAvailableMb ?? null,
        swapTotalMb: info?.swapTotalMb ?? null,
        swapFreeMb: info?.swapFreeMb ?? null,
        diskTotalMb: info?.diskTotalMb ?? null,
        diskFreeMb: info?.diskFreeMb ?? null,
        workingSessions: info?.capacity?.lanes.working ?? openTabs.length,
        workingMax: info?.runnerLimits?.workingMax ?? null,
        newSessionHold: Boolean(info?.newSessionHold),
        readyTools: tools.filter((t) => t.ready).map((t) => t.id),
      },
    });
  }

  const adviceById = offloadRecommendations(raw.map((r) => r.offloadInput));
  return raw.map((r) => ({
    ...r.summary,
    offload: adviceById.get(r.summary.id) ?? null,
  }));
}
