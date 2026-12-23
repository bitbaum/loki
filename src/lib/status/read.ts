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
import { workingRunsOf } from "./open-runs";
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
  const [snapshots, presence, runs, open, alerts] = await Promise.all([
    getRuntimeSnapshots(userId),
    getBuilderPresence(userId).catch(() => ({ cloud: false, local: false, any: false })),
    listRecentRuns(userId, { limit: 50, sinceMs: PROVIDER_SPENT_WINDOW_MS }).catch(() => []),
    // A window of zero: the open runs and nothing else.
    listRunsForSessionIndex(userId, 0).catch(() => []),
    // Platform's checks on the server reach Loki as the operator's alerts
    // (POST /api/notify/box). They are facts about Loki Cloud, and only the
    // operator's to see.
    operator ? getActiveAlerts(userId).catch(() => []) : Promise.resolve([]),
  ]);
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
      aiToolNames: AI_TOOL_NAMES,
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
    workingRuns: workingRunsOf(open, now.getTime()),
    viewer: operator ? "owner" : "member",
  };
}
