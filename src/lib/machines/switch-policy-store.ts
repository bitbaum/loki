/**
 * Read and write the account's switching policy in users.fleet_settings.
 * One account never sees another's policy.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { EMPTY_SWITCH_POLICY, parseSwitchPolicy, type SwitchPolicy } from "@/lib/switch-policy";

export async function readSwitchPolicy(userId: string): Promise<SwitchPolicy> {
  const row = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { fleetSettings: true },
  });
  return parseSwitchPolicy((row?.fleetSettings as { switchPolicy?: unknown } | null)?.switchPolicy);
}

export async function writeSwitchPolicy(
  userId: string,
  policy: SwitchPolicy,
): Promise<SwitchPolicy> {
  const clean = parseSwitchPolicy(policy);
  await db
    .update(users)
    .set({
      fleetSettings: sql`jsonb_set(coalesce(${users.fleetSettings}, '{}'::jsonb), '{switchPolicy}', ${JSON.stringify(clean)}::jsonb, true)`,
    })
    .where(eq(users.id, userId));
  return clean;
}

export { EMPTY_SWITCH_POLICY };
