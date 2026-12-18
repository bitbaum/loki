import type { MachineInfo } from "@/lib/machine-info";
import { desc, eq } from "drizzle-orm";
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
}): Promise<void> {
  const { userId, machineId, channel, seenAt, runnerVersion, info } = input;
  const seen = {
    channel,
    lastSeenAt: seenAt,
    ...(runnerVersion ? { runnerVersion } : {}),
    ...(info ? { info, name: info.hostname } : {}),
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
