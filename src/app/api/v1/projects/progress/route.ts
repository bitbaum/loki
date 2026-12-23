import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { loadProjectsProgress } from "@/lib/prd/progress-load";
import { getSessionUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/projects/progress: the projects this account worked on last,
 * each with how far its PRD is and the next item nothing links to yet.
 *
 * Auth: the browser's cookie session; it answers for the signed-in account.
 * Response: `{ ok: true, projects: ProjectProgress[], total }`. A PRD that
 * could not be read says so (`prd: "unread"`); it is never shown as "none".
 * Read-only.
 */
export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  return jsonOk(await loadProjectsProgress(userId));
}
