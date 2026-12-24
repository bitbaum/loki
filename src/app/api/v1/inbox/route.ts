import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { getSessionUserId } from "@/lib/session";
import { INBOX_FRESH_HEADER, readInbox } from "@/lib/inbox/list-shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/inbox — every decision that waits for the signed-in account,
 * one line each (redesign PRD 6.3): approvals, visitor reports, failed runs,
 * suggested fixes and, for the studio's owner, build requests.
 *
 * Auth: the browser's cookie session. It answers for that account only.
 * Response: `{ ok: true, inbox: LoadedInbox }` (src/lib/inbox/list.ts).
 * `unread` names a group whose source could not be read: the screen says so
 * and never shows that group as empty. `?count=1` answers `{ ok, total,
 * unread }` only. The answer is shared for a few seconds; the `x-loki-fresh`
 * header, sent after a decision, asks again. Read-only.
 */
export async function GET(req: Request) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const inbox = await readInbox(userId, { fresh: req.headers.has(INBOX_FRESH_HEADER) });
  // `?count=1`: only the number, for the navigation's badge. The same total
  // the list's first line says, so the two cannot disagree.
  if (new URL(req.url).searchParams.get("count") === "1") {
    return jsonOk({ total: inbox.total, unread: inbox.unread });
  }
  return jsonOk({ inbox });
}
