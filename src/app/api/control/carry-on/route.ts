import { NextRequest, NextResponse } from "next/server";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { carryOn, carryOnOptions } from "@/lib/handoff/carry-on";
import { getApiUserId } from "@/lib/session";

const Tab = z.string().trim().min(1).max(120);

// GET /api/control/carry-on?tab=…
// The AI tools and machines that can go on with an ended session now.
export async function GET(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const tab = Tab.safeParse(req.nextUrl.searchParams.get("tab"));
  if (!tab.success) return jsonError("Say which session.", 400);
  const result = await carryOnOptions(userId, tab.data);
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ options: result.options }, { headers: { "Cache-Control": "no-store" } });
}

// POST /api/control/carry-on  body: { tab, tool, machine }
// Go on with an ended session with another AI tool, or on another machine.
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(
    req,
    z.object({
      tab: Tab,
      tool: z.string().trim().min(1).max(40),
      machine: z.enum(BUILDER_CHANNELS),
    }),
  );
  if (body instanceof NextResponse) return body;
  const result = await carryOn(userId, body);
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ tab: result.tab, statusUrl: `/api/control/commands/${result.commandId}` });
}
