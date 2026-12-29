/**
 * A fresh authentication, recorded on the server for one session.
 * AccountKit and Auth.js both use this. A time the browser sends is ignored.
 *
 * Only two things may write the stamp:
 * - a real interactive sign-in completed in this request (credentials, OAuth,
 *   a magic link, an email code, or a passkey);
 * - the re-auth endpoint, after AccountKit's own verifier accepts the password.
 * A desktop-window handoff, a token session, setting a first password, and
 * linking an OAuth provider do not. Those last two also require a stamp that
 * is already fresh, so a stale session cannot mint a credential and then
 * pass re-auth with it.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { freshAuth } from "@/db/schema";
import { FRESH_SIGN_IN_MS } from "@/lib/session";

export function freshAuthHolds(authenticatedAt: Date | null, now = Date.now()): boolean {
  if (!authenticatedAt) return false;
  return now - authenticatedAt.getTime() <= FRESH_SIGN_IN_MS;
}

/** Paths whose completed request is a real interactive sign-in. */
export function interactiveSignInPath(path: string | null | undefined): boolean {
  if (!path) return false;
  if (path === "/sign-in/email" || path === "/sign-up/email" || path === "/sign-in/username")
    return true;
  if (path.startsWith("/callback/") || path.startsWith("/oauth2/callback/")) return true;
  if (path.startsWith("/magic-link/verify")) return true;
  if (path === "/sign-in/email-otp") return true;
  if (path === "/passkey/verify-authentication") return true;
  return (
    path === "/two-factor/verify-totp" ||
    path === "/two-factor/verify-otp" ||
    path === "/two-factor/verify-backup-code"
  );
}

/** Stamp only when this request finished a real interactive sign-in. */
export async function stampFreshAuthAfterSignIn(
  path: string | null | undefined,
  userId: string,
  sessionId: string,
): Promise<void> {
  if (!interactiveSignInPath(path) || !sessionId) return;
  await stampFreshAuth(userId, `accountkit:${sessionId}`);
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

/** Drop this session's stamp. A copied cookie then fails the fresh check. */
export async function clearFreshAuth(userId: string, sessionKey: string): Promise<void> {
  if (!userId || !sessionKey) return;
  await db
    .delete(freshAuth)
    .where(and(eq(freshAuth.sessionKey, sessionKey), eq(freshAuth.userId, userId)));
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
