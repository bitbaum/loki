import { jsonOk, jsonError } from "@/lib/api/route-helpers";
import { getSessionUserId } from "@/lib/session";
import { alreadyWords, approveFeedback, declineFeedback } from "@/lib/feedback/decide";
import { isDeclineReason } from "@/lib/feedback/decision-link";

/**
 * Approve or decline a report from Home — the same functions the signed
 * one-tap link uses (lib/feedback/decide.ts). Only the project's owner: both
 * act on the owner's runner. NOTE: /api/feedback is excluded from the auth
 * middleware, so the session check is the ONLY gate — do not remove.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as {
    verb?: string;
    reason?: string;
    ask?: string;
  };
  if (body.verb !== "approve" && body.verb !== "decline") return jsonError("Unknown verb", 400);
  const r =
    body.verb === "approve"
      ? await approveFeedback(userId, id, {
          ask: typeof body.ask === "string" ? body.ask : undefined,
        })
      : await declineFeedback(userId, id, isDeclineReason(body.reason) ? body.reason : null);
  if (r.kind === "missing") return jsonError("Report not found", 404);
  if (r.kind === "refused") return jsonError(r.message, 422);
  if (r.kind === "already") return jsonOk({ ...r, words: alreadyWords(r) });
  return jsonOk(r);
}
