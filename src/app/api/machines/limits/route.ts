import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { mayCleanMachine } from "@/lib/machines/cleanup-access";
import { readMachineLimits, writeMachineLimits } from "@/lib/machines/limits-store";
import { parseMachineLimits } from "@/lib/machines/limits";

export const dynamic = "force-dynamic";

const Machine = z.enum(["cloud", "local"]);
const Body = z.object({ machine: Machine, limits: z.record(z.string(), z.number()) });

/**
 * The limits a person set for a machine (R76). A signed-in person only: an
 * agent's token must not be able to raise the limit that holds the agent.
 * Loki Cloud holds every account's work, so only its operator changes it.
 */
export async function GET(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const machine = Machine.safeParse(req.nextUrl.searchParams.get("machine"));
  if (!machine.success) return jsonError("Unknown machine", 400);
  if (!mayCleanMachine(userId, machine.data)) return jsonError("Forbidden", 403);
  return jsonOk({ limits: await readMachineLimits(userId, machine.data) });
}

export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  if (!mayCleanMachine(userId, body.machine)) return jsonError("Forbidden", 403);
  return jsonOk({
    limits: await writeMachineLimits(userId, body.machine, parseMachineLimits(body.limits)),
  });
}
