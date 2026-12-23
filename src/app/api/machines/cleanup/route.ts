import { NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { mayCleanMachine } from "@/lib/machines/cleanup-access";

export const dynamic = "force-dynamic";

const Body = z.object({
  machine: z.enum(["cloud", "local"]),
  /** The plan the person confirmed. Without it the machine makes a plan. */
  planId: z
    .string()
    .regex(/^[0-9a-f]{8}$/)
    .optional(),
});

/**
 * POST /api/machines/cleanup — ask a machine what could go, or tell it to do
 * the one plan the person confirmed (redesign PRD 7.4). No path is accepted:
 * the machine knows its own plan, and reads every item again before it goes.
 */
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  if (!mayCleanMachine(userId, body.machine)) return jsonError("Forbidden", 403);
  try {
    const commandId = await enqueuePendingCommand({
      userId,
      type: "machine_cleanup",
      payload: { channel: body.machine, ...(body.planId ? { planId: body.planId } : {}) },
    });
    return jsonOk({ commandId, resultUrl: `/api/machines/cleanup/${commandId}` });
  } catch (err) {
    return jsonError(err instanceof Error ? err.message : "The cleanup did not start", 400);
  }
}
