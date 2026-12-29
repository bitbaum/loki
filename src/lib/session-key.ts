/**
 * The server's id for the session making this request.
 * AccountKit uses its session id. Auth.js uses the id written into the JWT
 * when the person signed in. Neither value comes from the request body.
 */
import { auth } from "@/auth";
import { sharedRuntimeEnabled } from "@bitbaum/accountkit/auth/switch";
import { sharedAuth } from "@/lib/auth/shared/runtime";

/** The session on these request headers. A token-opened session is not a person. */
export async function sessionKeyFromHeaders(
  headers: Headers,
): Promise<{ userId: string; sessionKey: string } | null> {
  if (!sharedRuntimeEnabled()) return currentSessionKey();
  const shared = await sharedAuth.sessionFor(headers);
  if (!shared?.user.id || !shared.session.id) return null;
  const { tokenSessionState } = await import("@/db/queries/token-sessions");
  let token: { live: boolean } | null;
  try {
    token = await tokenSessionState(shared.session.id);
  } catch {
    // A lookup that failed cannot prove this is a person. Refuse the session.
    return null;
  }
  if (token) return null;
  return { userId: shared.user.id, sessionKey: `accountkit:${shared.session.id}` };
}

export async function currentSessionKey(): Promise<{ userId: string; sessionKey: string } | null> {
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
