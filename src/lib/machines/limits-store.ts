/** A machine's limits, on the account that owns it (users.fleet_settings.machineLimits). */
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { parseMachineLimits, type MachineLimits } from "./limits";

export type MachineChannel = "cloud" | "local";

export async function readMachineLimits(
  userId: string,
  machine: MachineChannel,
): Promise<MachineLimits> {
  const row = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { fleetSettings: true },
  });
  const all = (row?.fleetSettings as { machineLimits?: Record<string, unknown> } | null)
    ?.machineLimits;
  return parseMachineLimits(all?.[machine]);
}

export async function writeMachineLimits(
  userId: string,
  machine: MachineChannel,
  limits: MachineLimits,
): Promise<MachineLimits> {
  const clean = parseMachineLimits(limits);
  await db
    .update(users)
    .set({
      fleetSettings: sql`jsonb_set(coalesce(${users.fleetSettings}, '{}'::jsonb) || jsonb_build_object('machineLimits', coalesce(${users.fleetSettings}->'machineLimits', '{}'::jsonb)), ${`{machineLimits,${machine}}`}, ${JSON.stringify(clean)}::jsonb, true)`,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
  return clean;
}
