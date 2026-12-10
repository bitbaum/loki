import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { getSessionUserId } from "@/lib/session";
import { loadInbox } from "@/lib/inbox/list-load";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/inbox — every decision that waits for the signed-in account,
 * one line each (redesign PRD 6.3): approvals, visitor reports, failed runs,
 * suggested fixes and, for the studio's owner, build requests.
 *
 * Auth: the browser's cookie session. It answers for that account only.
 * Response: `{ ok: true, inbox: LoadedInbox }` (src/lib/inbox/list.ts).
 * `unread` names a group whose source could not be read: the screen says so
 * and never shows that group as empty. Read-only.
 */
export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  return jsonOk({ inbox: await loadInbox(userId) });
}
