import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { getSessionUserId } from "@/lib/session";
import { readStatus } from "@/lib/status/read";

/**
 * GET /api/v1/status — this account's machines, their AI tools and their
 * sessions, from one model (redesign PRD 2.1, R1).
 *
 * Auth: the browser's cookie session. It answers for the signed-in account's
 * own machines only; there is no id to pass and so none to guess.
 *
 * Response: `{ ok: true, status: Status }` (src/lib/status/model.ts is the
 * one definition). A value the machine did not report is `null`, which a
 * screen shows as "not reported": never zero, never a default. Read-only.
 */
export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  return jsonOk({ status: await readStatus(userId) });
}
