/**
 * Reads an account's status: its machines, their AI tools and sessions
 * (src/lib/status/model.ts is the model; this only fetches the rows).
 *
 * Every read happens here, at request time. An age is only true against the
 * clock it is compared to, so no caller hands in rows it loaded earlier.
 */
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import { listRecentRuns, listRunsForSessionIndex } from "@/db/queries/orchestration-runs";
import { listWaitingStarts } from "@/db/queries/waiting-starts";
import { aiToolName } from "@/lib/prd-build/tool-name";
import { machineNameFor, ranOnName } from "@/lib/machine-name";
import { listMachines } from "@/db/queries/machines";
import { currentRows, isLegacyMachineId, MACHINE_ONLINE_MS } from "@/lib/machines/identity";
import { namesOfMachines } from "@/lib/machines/names";
import { controlOffer } from "@/lib/remote-capability";
import { modelLabel } from "@/lib/claude-transcript";
import { RESUMABLE_FOR_MS } from "@/lib/session-index";
import { indexedStates } from "@/lib/session-index-load";
import { openRunsOf } from "./open-runs";
import { computersFrom } from "./sidebar-computers";
import { PROVIDERS } from "@/lib/agents/provider-inventory";
import { PROVIDER_SPENT_WINDOW_MS, spentProviders } from "@/lib/provider-switch";
import { isOperatorId } from "@/lib/auth/operator";
import { getActiveAlerts } from "@/db/queries/alerts";
import { platformFacts } from "@/lib/machines/platform-facts";
import { machineStatusOf, type Status, type StatusSnapshot } from "./model";

const AI_TOOL_NAMES: Record<string, string> = Object.fromEntries(
  PROVIDERS.map((p) => [p.id, p.label]),
);

export async function readStatus(userId: string, now: Date = new Date()): Promise<Status> {
  // "Connected" is the rule every other reader of presence already uses
  // (connection flags that expire with the heartbeat), not a second one.
  const operator = isOperatorId(userId);
  const [snapshots, presence, runs, open, indexRuns, starts, rows, alerts] = await Promise.all([
    getRuntimeSnapshots(userId),
    getBuilderPresence(userId).catch(() => ({ cloud: false, local: false, any: false })),
    listRecentRuns(userId, { limit: 50, sinceMs: PROVIDER_SPENT_WINDOW_MS }).catch(() => []),
    // A window of zero: the open runs and nothing else.
    listRunsForSessionIndex(userId, 0).catch(() => []),
    // The session index's own rows, so a session has one status everywhere.
    listRunsForSessionIndex(userId, RESUMABLE_FOR_MS).catch(() => []),
    listWaitingStarts(userId, now.getTime()).catch(() => []),
    listMachines(userId).catch(() => []),
    // Platform's checks on the server reach Loki as the operator's alerts
    // (POST /api/notify/box). They are facts about Loki Cloud, and only the
    // operator's to see.
    operator ? getActiveAlerts(userId).catch(() => []) : Promise.resolve([]),
  ]);
  // One row per computer, even when two computers share the local channel.
  // Return only the id and display name, never pairing material.
  const current = currentRows(rows, now.getTime());
  const names = namesOfMachines(current);
  const screens = current.flatMap((row) => {
    if (
      row.channel !== "local" ||
      !row.hostKeyHash ||
      isLegacyMachineId(row.machineId) ||
      !row.lastSeenAt ||
      now.getTime() - row.lastSeenAt.getTime() > MACHINE_ONLINE_MS ||
      controlOffer({
        version: row.runnerVersion,
        screen: row.info?.screen,
        headless: row.info?.role === "server" || Boolean(row.runnerVersion?.startsWith("box-")),
      }) !== "control"
    )
      return [];
    return [{ id: row.machineId, name: names.byId[row.machineId]! }];
  });
  const platform = operator
    ? platformFacts(
        alerts
          .filter((a) => (a.metadata as { source?: unknown } | null)?.source === "box")
          .map((a) => {
            const lastSeenAt = (a.metadata as { lastSeenAt?: unknown } | null)?.lastSeenAt;
            return {
              title: a.title,
              description: a.description,
              at: typeof lastSeenAt === "number" ? new Date(lastSeenAt) : a.createdAt,
            };
          }),
        now.getTime(),
      )
    : null;
  const indexed = indexedStates(snapshots, indexRuns, now.getTime());
  const outOfQuota = spentProviders(runs, now.getTime());
  const machines = snapshots.map((row) => {
    const snapshot: StatusSnapshot = {
      channel: row.channel,
      observedAt: row.observedAt,
      runnerVersion: row.runnerVersion,
      machine: row.machine,
      powerSource: row.powerSource,
      panes: row.panes,
      aiTools: row.providerInventory,
    };
    return machineStatusOf(snapshot, {
      connected: row.channel === "cloud" ? presence.cloud : presence.local,
      now,
      name: ranOnName(names, {
        channel: row.channel,
        hostname: row.machine?.hostname,
        computer: row.machine?.capacity?.machine_id,
      }),
      aiToolNames: AI_TOOL_NAMES,
      indexed: indexed.get(row.channel),
      outOfQuota,
      platform: row.channel === "cloud" ? platform : null,
    });
  });
  // Loki Cloud first, then by name; a machine with no name last.
  machines.sort(
    (a, b) =>
      Number(b.channel === "cloud") - Number(a.channel === "cloud") ||
      (a.name ?? "￿").localeCompare(b.name ?? "￿"),
  );
  return {
    machines,
    readAt: now.toISOString(),
    openRuns: openRunsOf(open, now.getTime(), names),
    queued: starts.map((s) => ({
      id: s.id,
      tab: s.tab,
      channel: s.channel,
      title: s.title,
      aiTool: s.agent && aiToolName(s.agent),
      model: s.model && modelLabel(s.model),
      machine: s.channel && machineNameFor(names, s.channel),
      runId: s.runId,
      askedAt: s.askedAt,
      line: s.line,
    })),
    names,
    computers: computersFrom(rows, now.getTime()),
    screens,
    viewer: operator ? "owner" : "member",
  };
}

/** How long one reading answers everybody who asks at the same moment. */
const SAME_MOMENT_MS = 2_000;
const lately = new Map<string, { at: number; status: Promise<Status> }>();

/**
 * The status as read within the last two seconds. One answer of Ask Loki asks
 * for it from several places at once; they must hear the same thing, and one
 * reading is enough.
 */
export function readStatusOnce(userId: string): Promise<Status> {
  const now = Date.now();
  const kept = lately.get(userId);
  if (kept && now - kept.at < SAME_MOMENT_MS) return kept.status;
  for (const [id, entry] of lately) if (now - entry.at >= SAME_MOMENT_MS) lately.delete(id);
  const status = readStatus(userId);
  lately.set(userId, { at: now, status });
  // A failed reading is not kept: the next one asks again.
  status.catch(() => lately.delete(userId));
  return status;
}
