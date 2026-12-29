/**
 * Prove again that the signed-in person is here. The password is checked on
 * the server, and only then is this session stamped. A time sent by the
 * browser is ignored.
 */
import { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { getPersonSessionUserId } from "@/lib/session";
import { getUserById } from "@/db/queries/users";
import { verifyPassword } from "@/lib/password";
import { currentSessionKey } from "@/lib/session-key";
import { stampFreshAuth } from "@/lib/fresh-auth";
import { checkRateLimit } from "@/lib/rate-limit";

const Body = z.object({ password: z.string().min(1).max(200) });

export async function POST(req: NextRequest) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in as yourself.", 401);
  if (!checkRateLimit(`reauth:${userId}`, 8, 10 * 60_000))
    return jsonError("Too many tries. Wait ten minutes.", 429);
  const body = await readJsonBody(req, Body);
  if (body instanceof Response) return body;
  const user = await getUserById(userId);
  if (!user?.passwordHash) return jsonError("Sign in again, then try this.", 401);
  if (!(await verifyPassword(body.password, user.passwordHash)))
    return jsonError("That password did not match.", 401);
  const current = await currentSessionKey();
  if (!current || current.userId !== userId) return jsonError("Sign in again, then try this.", 401);
  await stampFreshAuth(userId, current.sessionKey);
  return jsonOk({ fresh: true });
}
