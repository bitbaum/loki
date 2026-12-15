import { NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { sealSecret } from "@/lib/secret-box";
import { deleteHetznerKey, saveHetznerKey } from "@/db/queries/hetzner-keys";
import { forgetHetznerServers, listHetznerServers } from "@/lib/machines/hetzner";
import { HETZNER_KEY_TRIES_PER_HOUR, MACHINES_COPY } from "@/config/machines";
import { SaveHetznerKeyBody } from "@/lib/machines/ai-tool-body";

/**
 * The person's own Hetzner key, for the Machines page.
 * POST: try the key with Hetzner (one read), and keep it sealed only if it
 * works. DELETE: forget it. The key never comes back to a browser.
 */
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  if (!checkRateLimit(`hetzner-key:${userId}`, HETZNER_KEY_TRIES_PER_HOUR, 3_600_000))
    return jsonError(MACHINES_COPY.servers.errors.rateLimited, 429);
  const body = await readJsonBody(req, SaveHetznerKeyBody);
  if (body instanceof NextResponse) return body;
  const tried = await listHetznerServers(body.key);
  if (!tried.ok) return jsonError(MACHINES_COPY.servers.errors[tried.reason], 400);
  await saveHetznerKey(userId, sealSecret(body.key));
  forgetHetznerServers(userId);
  return jsonOk({ servers: tried.servers.length });
}

export async function DELETE() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  await deleteHetznerKey(userId);
  forgetHetznerServers(userId);
  return jsonOk({});
}
