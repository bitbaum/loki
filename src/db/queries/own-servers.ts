import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { ownServers, type OwnServerRow } from "@/db/schema";
import type { OwnServerFields, ServerProvider } from "@/lib/machines/own-servers";

const one = (userId: string, provider: ServerProvider, serverId: string) =>
  and(
    eq(ownServers.userId, userId),
    eq(ownServers.provider, provider),
    eq(ownServers.serverId, serverId),
  );

export async function listOwnServers(userId: string): Promise<OwnServerRow[]> {
  return db
    .select()
    .from(ownServers)
    .where(eq(ownServers.userId, userId))
    .orderBy(asc(ownServers.createdAt));
}

/** A server at another company, as the person described it. */
export async function addOwnServer(
  userId: string,
  serverId: string,
  fields: OwnServerFields,
): Promise<void> {
  await db.insert(ownServers).values({ userId, provider: "own", serverId, ...fields });
}

export async function changeOwnServer(
  userId: string,
  serverId: string,
  fields: OwnServerFields,
): Promise<boolean> {
  const rows = await db
    .update(ownServers)
    .set({ ...fields, updatedAt: new Date() })
    .where(one(userId, "own", serverId))
    .returning({ id: ownServers.serverId });
  return rows.length > 0;
}

export async function removeOwnServer(userId: string, serverId: string): Promise<boolean> {
  const rows = await db
    .delete(ownServers)
    .where(one(userId, "own", serverId))
    .returning({ id: ownServers.serverId });
  return rows.length > 0;
}

/** The person's own name and note for a server Hetzner lists. */
export async function describeHetznerServer(
  userId: string,
  serverId: string,
  said: { name: string | null; note: string | null },
): Promise<void> {
  await db
    .insert(ownServers)
    .values({ userId, provider: "hetzner", serverId, ...said })
    .onConflictDoUpdate({
      target: [ownServers.userId, ownServers.provider, ownServers.serverId],
      set: { ...said, updatedAt: new Date() },
    });
}
