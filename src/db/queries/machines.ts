import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import type { MachineInfo } from "@/lib/machine-info";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { machines, type MachineRow } from "@/db/schema";

/** A heartbeat arrived from this machine: remember it, with its own readings. */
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
