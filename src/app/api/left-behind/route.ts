import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { loadLeftEverywhere, type LeftEverywhere } from "@/lib/left-behind/load";
import { getSessionUserId } from "@/lib/session";

/**
 * GET /api/left-behind: what nobody touched for 14 days on any of this
 * account's own projects, oldest first (PRD compute-continuity R941). A
 * decision goes to the project's own route (/api/v1/projects/:id/left-behind).
 */
export type LeftEverywhereResponse = { ok: true } & LeftEverywhere;

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  return jsonOk(await loadLeftEverywhere(userId));
}
