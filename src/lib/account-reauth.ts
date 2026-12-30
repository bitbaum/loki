/**
 * Re-auth checks the credential AccountKit holds, not Loki's users.password_hash.
 * After a reset those two can differ, and the old password must fail.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { authAccounts, authPasskeys } from "@/db/schema";
import { sharedAuth } from "@/lib/auth/shared/runtime";

export async function accountKitHasPassword(userId: string): Promise<boolean> {
  if (!userId) return false;
  const [row] = await db
    .select({ password: authAccounts.password })
    .from(authAccounts)
    .where(and(eq(authAccounts.userId, userId), eq(authAccounts.providerId, "credential")))
    .limit(1);
  return Boolean(row?.password);
}

export async function accountKitHasPasskey(userId: string): Promise<boolean> {
  if (!userId) return false;
  const [row] = await db
    .select({ id: authPasskeys.id })
    .from(authPasskeys)
    .where(eq(authPasskeys.userId, userId))
    .limit(1);
  return Boolean(row);
}

/** AccountKit's own verifier, including a legacy Loki hash it still accepts. */
export async function accountKitPasswordMatches(
  headers: Headers,
  password: string,
): Promise<boolean> {
  if (!password) return false;
  try {
    const result = await sharedAuth.getAuth().api.verifyPassword({
      body: { password },
      headers,
    });
    return result?.status === true;
  } catch {
    return false;
  }
}
