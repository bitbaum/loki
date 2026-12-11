import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { getSessionUserId } from "@/lib/session";
import { loadMorningBrief } from "@/lib/inbox/morning-brief-load";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/brief — the morning brief at the top of the Inbox (redesign
 * PRD 6.3): up to four lines, each one sentence with the place it opens.
 *
 * Auth: the browser's cookie session; it answers for the signed-in account.
 * Response: `{ ok: true, brief: MorningBrief }`. A line with no data is not
 * in the list. Read-only.
 */
export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  return jsonOk({ brief: await loadMorningBrief(userId) });
}
