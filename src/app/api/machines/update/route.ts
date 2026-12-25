import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { ComputerId, NOT_YOUR_COMPUTER, commandTarget } from "@/lib/machines/command-target";
import { DemoBlockedError } from "@/lib/demo-guard";

const Body = z.object({ computer: ComputerId.unwrap(), anyway: z.boolean().default(false) });

/**
 * POST /api/machines/update: Loki Desktop on one of this person's computers
 * installs its newest version (lib/machines/app-update). Which version and
 * from where is that computer's own business; nothing here can name either.
 */
export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const target = await commandTarget(userId, "local", body.computer);
  if (!target) return jsonError(NOT_YOUR_COMPUTER, 404);
  try {
    const commandId = await enqueuePendingCommand({
      userId,
      type: "app_update",
      payload: { ...target, anyway: body.anyway },
    });
    return jsonOk({ commandId, resultUrl: `/api/machines/update/${commandId}` });
  } catch (e) {
    if (e instanceof DemoBlockedError) return jsonError(e.message, 403);
    throw e;
  }
}
