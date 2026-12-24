import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import type { MachineInfo } from "@/lib/machine-info";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { legacyMachineId } from "@/lib/machines/identity";
import {
  machineShares,
  machines,
  runtimeSnapshots,
  userProjects,
  type MachineRow,
} from "@/db/schema";

/**
 * A heartbeat arrived from this machine: remember it, with its own readings.
 * The name and note its person gave it are never written here, and what it is
 * made of stays when a heartbeat does not say it.
 */
export async function seeMachine(input: {
  userId: string;
  machineId: string;
  channel: string;
  seenAt: Date;
  runnerVersion?: string;
  info?: MachineInfo;
  aiTools?: ProviderInventoryEntry[];
}): Promise<void> {
  const { userId, machineId, channel, seenAt, runnerVersion, info, aiTools } = input;
  const seen = {
    channel,
    lastSeenAt: seenAt,
    ...(runnerVersion ? { runnerVersion } : {}),
    ...(info ? { info, name: info.hostname } : {}),
    ...(info?.profile ? { profile: info.profile } : {}),
    ...(aiTools ? { aiTools } : {}),
  };
  await db
    .insert(machines)
    .values({ userId, machineId, firstSeenAt: seenAt, ...seen })
    .onConflictDoUpdate({ target: [machines.userId, machines.machineId], set: seen });
}

export async function listMachines(userId: string): Promise<MachineRow[]> {
  return db
    .select()
    .from(machines)
    .where(eq(machines.userId, userId))
    .orderBy(desc(machines.lastSeenAt))
    .limit(100);
}

/** One machine of this account, or null: another account's id finds nothing. */
export async function getOwnMachine(userId: string, machineId: string): Promise<MachineRow | null> {
  const [row] = await db
    .select()
    .from(machines)
    .where(and(eq(machines.userId, userId), eq(machines.machineId, machineId)))
    .limit(1);
  return row ?? null;
}

/** Name one's own machine, or write a note on it; false when it is not theirs. */
export async function describeMachine(
  userId: string,
  machineId: string,
  change: { displayName?: string | null; note?: string | null },
): Promise<boolean> {
  const rows = await db
    .update(machines)
    .set(change)
    .where(and(eq(machines.userId, userId), eq(machines.machineId, machineId)))
    .returning({ id: machines.machineId });
  return rows.length > 0;
}

/**
 * Forget one's own machine: its row, who it was shared with, the last report
 * when it was this machine's, and the projects set to it, which go back to
 * any computer. Nothing on the machine itself is touched.
 */
export async function forgetMachine(userId: string, machineId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const gone = await tx
      .delete(machines)
      .where(and(eq(machines.userId, userId), eq(machines.machineId, machineId)))
      .returning({ channel: machines.channel });
    const row = gone[0];
    if (!row) return false;
    await tx
      .update(userProjects)
      .set({ machinePref: null })
      .where(and(eq(userProjects.userId, userId), eq(userProjects.machinePref, machineId)));
    await tx
      .update(machineShares)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(machineShares.ownerUserId, userId),
          eq(machineShares.machineId, machineId),
          isNull(machineShares.revokedAt),
        ),
      );
    // A report with no id in it came from the runner that sends none.
    const unsaid = legacyMachineId(row.channel);
    await tx
      .delete(runtimeSnapshots)
      .where(
        and(
          eq(runtimeSnapshots.userId, userId),
          eq(runtimeSnapshots.channel, row.channel === "cloud" ? "cloud" : "local"),
          sql`coalesce(${runtimeSnapshots.machine}->'capacity'->>'machine_id', ${unsaid}) = ${machineId}`,
        ),
      );
    return true;
  });
}
