import type { NextRequest } from "next/server";
import { jsonError, jsonOk, z } from "@/lib/api/route-helpers";
import { getSessionUserId } from "@/lib/session";
import { loadGoingOn } from "@/lib/session-going-on-load";

/**
 * GET /api/terminal/going-on?machine=cloud|local&tab=<tab>&since=<epoch ms>
 *
 * "What's going on?" for one of the person's own sessions (R68), from recorded
 * facts: `{ ok: true, goingOn: GoingOn }` (lib/session-going-on). No model is
 * asked. A session that is not theirs, or is gone, answers 404.
 */
const Query = z.object({
  machine: z.enum(["cloud", "local"]),
  tab: z.string().trim().min(1).max(200),
  since: z.coerce.number().int().positive().nullable().catch(null),
});

export async function GET(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const query = req.nextUrl.searchParams;
  const parsed = Query.safeParse({
    machine: query.get("machine"),
    tab: query.get("tab"),
    since: query.get("since"),
  });
  if (!parsed.success) return jsonError("Name the session.", 400);
  const goingOn = await loadGoingOn(userId, parsed.data);
  return goingOn ? jsonOk({ goingOn }) : jsonError("That session is not open any more.", 404);
}
