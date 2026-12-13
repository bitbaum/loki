import { eq } from "drizzle-orm";
import { db } from "@/db";
import { hetznerKeys, type HetznerKeyRow } from "@/db/schema";

export async function getHetznerKey(userId: string): Promise<HetznerKeyRow | null> {
  const row = await db.query.hetznerKeys.findFirst({ where: eq(hetznerKeys.userId, userId) });
  return row ?? null;
}

/** A new key replaces the old one. */
export async function saveHetznerKey(userId: string, sealed: string): Promise<void> {
  await db
    .insert(hetznerKeys)
    .values({ userId, sealed })
    .onConflictDoUpdate({ target: hetznerKeys.userId, set: { sealed, createdAt: new Date() } });
}

export async function deleteHetznerKey(userId: string): Promise<void> {
  await db.delete(hetznerKeys).where(eq(hetznerKeys.userId, userId));
}
