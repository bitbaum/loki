/**
 * POST /api/free-build/v1/messages: the AI behind a welcome build
 * (lib/build-engine/free-gateway.ts says why it is an address of Loki's and
 * not a key). Called by the coding agent in the person's builder with the pass
 * from its unit env. Answers in the vendor's own format, streamed through.
 */
import { NextResponse, type NextRequest } from "next/server";
import { countRunsOnEngine } from "@/db/queries/build-allowance";
import { RUN_ENGINE } from "@/lib/build-engine/allowance";
import {
  FREE_BUILD_VENDOR_URL,
  freeBuildKey,
  freeBuildModels,
} from "@/lib/build-engine/free-engine";
import { freeRequest, passHolder } from "@/lib/build-engine/free-gateway";
import { denyDemoInHandler } from "@/lib/demo-guard";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Longer than any build runs; after it the pass opens nothing. */
const BUILD_WINDOW_MS = 6 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** One account's share of a day's free requests. */
const REQUESTS_A_DAY = 250;

const refuse = (status: number, type: string, message: string) =>
  NextResponse.json({ type: "error", error: { type, message } }, { status });

export async function POST(req: NextRequest): Promise<Response> {
  const token =
    /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ??
    req.headers.get("x-api-key");
  const userId = passHolder(token);
  if (!userId) return refuse(401, "authentication_error", "This pass is not valid.");
  const demoDenied = await denyDemoInHandler(userId, "spend");
  if (demoDenied) return demoDenied;
  const since = new Date(Date.now() - BUILD_WINDOW_MS);
  if ((await countRunsOnEngine(userId, RUN_ENGINE.FREE_WELCOME, since)) === 0)
    return refuse(403, "permission_error", "No welcome build is under way.");
  if (!checkRateLimit(`free-build:${userId}`, REQUESTS_A_DAY, DAY_MS))
    return refuse(403, "permission_error", "Today's free AI for this account is used up.");

  const key = freeBuildKey();
  const body: unknown = await req.json().catch(() => null);
  let last: Response | null = null;
  // The free models are shared by everyone and often full: ask the next one.
  for (const model of key ? freeBuildModels() : []) {
    const request = freeRequest(body, model);
    if (!request) return refuse(400, "invalid_request_error", "This is not a message request.");
    const res = await fetch(`${FREE_BUILD_VENDOR_URL}/messages`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "anthropic-version": req.headers.get("anthropic-version") ?? "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify(request),
      signal: req.signal,
    }).catch(() => null);
    if (res?.ok)
      return new Response(res.body, {
        headers: {
          "content-type": res.headers.get("content-type") ?? "application/json",
          "cache-control": "no-store",
        },
      });
    await last?.body?.cancel().catch(() => {});
    last = res;
  }
  await last?.body?.cancel().catch(() => {});
  return refuse(529, "overloaded_error", "No free model is answering right now.");
}
