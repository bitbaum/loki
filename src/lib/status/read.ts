/**
 * Reads an account's status: its machines, their AI tools and sessions
 * (src/lib/status/model.ts is the model; this only fetches the rows).
 *
 * Both reads happen here, at request time. An age is only true against the
 * clock it is compared to, so no caller hands in rows it loaded earlier.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { runnerPresence } from "@/db/schema";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { PROVIDERS } from "@/lib/agents/provider-inventory";
import { machineStatusOf, type Status, type StatusSnapshot } from "./model";

const AI_TOOL_NAMES: Record<string, string> = Object.fromEntries(
  PROVIDERS.map((p) => [p.id, p.label]),
);

export async function readStatus(userId: string, now: Date = new Date()): Promise<Status> {
  const [snapshots, [presence]] = await Promise.all([
    getRuntimeSnapshots(userId),
    db
      .select({
        cloud: runnerPresence.cloudConnected,
        local: runnerPresence.localConnected,
      })
      .from(runnerPresence)
      .where(eq(runnerPresence.userId, userId))
      .limit(1),
  ]);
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
    const connected = row.channel === "cloud" ? presence?.cloud : presence?.local;
    return machineStatusOf(snapshot, {
      connected: connected ?? false,
      now,
      aiToolNames: AI_TOOL_NAMES,
    });
  });
  // Loki Cloud first, then by name; a machine with no name last.
  machines.sort(
    (a, b) =>
      Number(b.channel === "cloud") - Number(a.channel === "cloud") ||
      (a.name ?? "￿").localeCompare(b.name ?? "￿"),
  );
  return { machines, readAt: now.toISOString() };
}
