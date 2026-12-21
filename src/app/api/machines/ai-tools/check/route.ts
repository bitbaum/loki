import { NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { getExecutionAccess } from "@/lib/execution-access";
import { z } from "@/lib/api/route-helpers";

export const dynamic = "force-dynamic";

const Body = z.object({
  machine: z.enum(["cloud", "local"]),
});

/**
 * POST /api/machines/ai-tools/check — ask this machine's runner to re-probe
 * every AI tool now (identity, sign-in, subscription). The answer is read at
 * resultUrl; Compute waits, then reloads the new report.
 */
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  if (body.machine === "cloud") {
    const access = await getExecutionAccess(userId).catch(() => null);
    if (!access?.cloudBuilderAllowed) return jsonError("Forbidden", 403);
  }
  try {
    const commandId = await enqueuePendingCommand({
      userId,
      type: "provider_check",
      payload: { channel: body.machine },
    });
    return jsonOk({
      commandId,
      resultUrl: `/api/machines/ai-tools/check/${commandId}`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "The check did not start";
    return jsonError(message, 400);
  }
}
