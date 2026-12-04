import { jsonOk, jsonError } from "@/lib/api/route-helpers";
import { getSessionUserId } from "@/lib/session";
import { listWaitingReports } from "@/db/queries/site-feedback";

/**
 * The reports waiting for the owner's decision, one row each, fresh first
 * (Home's "Visitor reports to read"). NOTE: /api/feedback is excluded from the
 * auth middleware, so the session check is the ONLY gate — do not remove.
 */
export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  return jsonOk({ reports: await listWaitingReports(userId) });
}
