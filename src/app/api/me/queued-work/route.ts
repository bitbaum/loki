import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { getSessionUserId } from "@/lib/session";
import { listQueuedBuilds } from "@/db/queries/queued-builds";

/**
 * GET /api/me/queued-work — this account's own work that is saved for Loki to
 * start (execution-status "queued-for-loki"), newest first: what Home's one
 * calm card is drawn from. Only the project's name and when it was asked: the
 * operator's side of it (who takes it over, why it did not start) is never
 * sent to the person waiting.
 */
export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const builds = await listQueuedBuilds({ userId });
  return jsonOk({
    queued: builds.map((b) => ({ projectId: b.projectId, projectName: b.projectName, at: b.at })),
  });
}
