import { NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { getExecutionAccess } from "@/lib/execution-access";
import { isOperatorId } from "@/lib/auth/operator";
import { DemoBlockedError } from "@/lib/demo-guard";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { CHECK_AI_TOOLS_WAIT_MS } from "@/lib/agents/provider-inventory";

export const dynamic = "force-dynamic";

const Body = z.object({
  channel: z.enum(BUILDER_CHANNELS),
});

/**
 * POST /api/machines/check-tools — ask this machine to re-probe every AI
 * tool now, including sign-in. The answer is read at resultUrl.
 */
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  if (body.channel === "cloud") {
    const access = await getExecutionAccess(userId).catch(() => null);
    if (!isOperatorId(userId) && !access?.cloudBuilderAllowed) return jsonError("Forbidden", 403);
  }
  try {
    const commandId = await enqueuePendingCommand({
      userId,
      type: "provider_check",
      payload: { channel: body.channel },
    });
    return jsonOk({
      commandId,
      resultUrl: `/api/machines/check-tools/${commandId}`,
      waitMs: CHECK_AI_TOOLS_WAIT_MS,
    });
  } catch (err) {
    if (err instanceof DemoBlockedError) return jsonError(err.message, 403);
    throw err;
  }
}
