import { NextRequest, NextResponse } from "next/server";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { getApiUserId } from "@/lib/session";
import { continueInCloud } from "@/lib/continue-in-cloud-run";

// POST /api/control/continue-in-cloud  body: { tab, agent? }
// Move a session on this computer to the cloud builder: this computer's agent
// is asked to push its work to a branch, and the cloud continues from it
// (lib/continue-in-cloud). Answers with the cloud session's tab to open.
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(
    req,
    z.object({
      tab: z.string().min(1).max(120),
      agent: z.string().max(40).optional(),
      targetChannel: z.enum(["cloud", "local"]).optional(),
      targetMachineId: z.string().trim().min(1).max(120).optional(),
      sourceChannel: z.enum(["cloud", "local"]).optional(),
      sourceMachineId: z.string().trim().min(1).max(120).optional(),
    }),
  );
  if (body instanceof NextResponse) return body;
  const result = await continueInCloud(userId, {
    tab: body.tab,
    agent: body.agent ?? null,
    targetChannel: body.targetChannel,
    targetMachineId: body.targetMachineId ?? null,
    sourceChannel: body.sourceChannel,
    sourceMachineId: body.sourceMachineId ?? null,
  });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({
    cloudTab: result.cloudTab,
    branch: result.branch,
    handoffAsked: result.handoffAsked,
    targetChannel: result.targetChannel,
    targetMachineId: result.targetMachineId,
    targetName: result.targetName,
  });
}
