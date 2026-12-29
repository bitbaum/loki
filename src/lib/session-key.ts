/**
 * The server's id for the session making this request.
 * AccountKit uses its session id. Auth.js uses the id written into the JWT
 * when the person signed in. Neither value comes from the request body.
 */
import { auth } from "@/auth";
import { sharedRuntimeEnabled } from "@bitbaum/accountkit/auth/switch";
import { sharedAuth } from "@/lib/auth/shared/runtime";

/** Test seam: the session-path checks set the AccountKit session without a cookie. */
let sessionKeyForTests: { userId: string; sessionKey: string } | null | undefined;

export function setCurrentSessionKeyForTests(
  session: { userId: string; sessionKey: string } | null,
): void {
  sessionKeyForTests = session;
}

export async function currentSessionKey(): Promise<{ userId: string; sessionKey: string } | null> {
  if (sessionKeyForTests !== undefined) return sessionKeyForTests;
  if (sharedRuntimeEnabled()) {
    const shared = await sharedAuth.getSession();
    if (!shared?.user.id || !shared.session.id) return null;
    return { userId: shared.user.id, sessionKey: `accountkit:${shared.session.id}` };
  }
  const session = await auth();
  const userId = session?.user?.id;
  const sid = session?.user && "sid" in session.user ? String(session.user.sid ?? "") : "";
  if (!userId || !sid) return null;
  return { userId, sessionKey: `authjs:${sid}` };
}
