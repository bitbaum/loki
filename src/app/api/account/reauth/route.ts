/**
 * Prove again that the signed-in person is here. On AccountKit the password
 * is checked by AccountKit's own verifier. A time sent by the browser is ignored.
 * People with no password sign in again, or use a passkey, instead.
 */
import { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { getPersonSessionUserId } from "@/lib/session";
import { currentSessionKey, sessionKeyFromHeaders } from "@/lib/session-key";
import { getUserById } from "@/db/queries/users";
import { verifyPassword } from "@/lib/password";
import { stampFreshAuth } from "@/lib/fresh-auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { sharedRuntimeEnabled } from "@bitbaum/accountkit/auth/switch";
import {
  accountKitHasPasskey,
  accountKitHasPassword,
  accountKitPasswordMatches,
} from "@/lib/account-reauth";

const Body = z.object({ password: z.string().min(1).max(200) });

export async function GET(req: NextRequest) {
  const fromCookie = await sessionKeyFromHeaders(req.headers);
  const userId = fromCookie?.userId ?? (await getPersonSessionUserId());
  if (!userId) return jsonError("Sign in as yourself.", 401);
  if (sharedRuntimeEnabled()) {
    return jsonOk({
      password: await accountKitHasPassword(userId),
      passkey: await accountKitHasPasskey(userId),
    });
  }
  const row = await getUserById(userId);
  let password = false;
  if (row) password = Boolean(row.passwordHash);
  return jsonOk({ password, passkey: false });
}

export async function POST(req: NextRequest) {
  const fromCookie = await sessionKeyFromHeaders(req.headers);
  const userId = fromCookie?.userId ?? (await getPersonSessionUserId());
  if (!userId) return jsonError("Sign in as yourself.", 401);
  if (!checkRateLimit(`reauth:${userId}`, 8, 10 * 60_000))
    return jsonError("Too many tries. Wait ten minutes.", 429);
  const body = await readJsonBody(req, Body);
  if (body instanceof Response) return body;

  if (sharedRuntimeEnabled()) {
    if (!(await accountKitHasPassword(userId)))
      return jsonError("Sign in again with the way you usually use.", 401);
    if (!(await accountKitPasswordMatches(req.headers, body.password)))
      return jsonError("That password did not match.", 401);
  } else {
    const row = await getUserById(userId);
    if (!row || !row.passwordHash)
      return jsonError("Sign in again with the way you usually use.", 401);
    if (!(await verifyPassword(body.password, row.passwordHash)))
      return jsonError("That password did not match.", 401);
  }

  const current = fromCookie ?? (await currentSessionKey());
  if (!current || current.userId !== userId) return jsonError("Sign in again, then try this.", 401);
  await stampFreshAuth(userId, current.sessionKey);
  return jsonOk({ fresh: true });
}
