import { NextRequest } from "next/server";
import { getApiUserId } from "@/lib/session";
import { dismissAlert } from "@/db/queries/alerts";
import { resolveEscalation } from "@/db/queries/run-escalations";
import { jsonOk, jsonError } from "@/lib/api/route-helpers";

export async function PATCH(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);

  const params = await props.params;
  const result = await dismissAlert(params.id, userId);

  if (result.length === 0) {
    return jsonError("Alert not found or already dismissed", 404);
  }

  // Putting "4 runs in a row failed" away is the person saying it is handled, so
  // the ladder that raised it closes too. Otherwise a project that stopped
  // running could never be cleared by anyone.
  for (const alert of result) {
    const projectKey = alert.type === "run_escalation" ? alert.metadata?.projectKey : null;
    if (typeof projectKey === "string" && projectKey) {
      await resolveEscalation(userId, projectKey, "manual");
    }
  }

  return jsonOk({ dismissed: true });
}
