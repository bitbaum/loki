import { NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  forgetOwnPage,
  keepOwnPage,
  OwnPageBody,
  ownPageFor,
  ownPageKeyUser,
} from "@/lib/own-browser-page";

export const dynamic = "force-dynamic";

/**
 * The page the person sent from their own browser (lib/browser/own-page).
 * POST: the Loki extension, with the person's own Loki session, on their
 * click. GET: the Terminal's browser panel. DELETE: forget it.
 */
export async function POST(req: NextRequest) {
  // The extension's key (it cannot carry the session cookie), else a session.
  const bearer = req.headers.get("authorization")?.match(/^Bearer (opk1\.\S+)$/)?.[1];
  const userId = bearer ? ownPageKeyUser(bearer) : await getApiUserId();
  if (!userId)
    return jsonError("Open Loki in this browser once, signed in, then press it again.", 401);
  if (!checkRateLimit(`own-page:${userId}`, 30, 60_000))
    return jsonError("Too many pages at once.", 429);
  const body = await readJsonBody(req, OwnPageBody);
  if (body instanceof NextResponse) return body;
  keepOwnPage(userId, body);
  return jsonOk({});
}

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  return NextResponse.json(
    { page: ownPageFor(userId) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  forgetOwnPage(userId);
  return jsonOk({});
}
