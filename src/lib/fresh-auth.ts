/**
 * A fresh authentication, recorded on the server for one session.
 * AccountKit and Auth.js both use this. A time the browser sends is ignored.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { freshAuth } from "@/db/schema";
import { FRESH_SIGN_IN_MS } from "@/lib/session";

export function freshAuthHolds(authenticatedAt: Date | null, now = Date.now()): boolean {
  if (!authenticatedAt) return false;
  return now - authenticatedAt.getTime() <= FRESH_SIGN_IN_MS;
}

export async function stampFreshAuth(
  userId: string,
  sessionKey: string,
  at = new Date(),
): Promise<void> {
  if (!userId || !sessionKey) return;
  await db
    .insert(freshAuth)
    .values({ sessionKey, userId, authenticatedAt: at })
    .onConflictDoUpdate({
      target: freshAuth.sessionKey,
      set: { userId, authenticatedAt: at },
    });
}

export async function freshAuthAt(userId: string, sessionKey: string): Promise<Date | null> {
  if (!userId || !sessionKey) return null;
  const [row] = await db
    .select({ authenticatedAt: freshAuth.authenticatedAt })
    .from(freshAuth)
    .where(and(eq(freshAuth.sessionKey, sessionKey), eq(freshAuth.userId, userId)))
    .limit(1);
  return row?.authenticatedAt ?? null;
}
