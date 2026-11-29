import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/route-helpers";
import { isValidUuid } from "@/lib/utils";
import { getSessionUserId } from "@/lib/session";
import { getFeedbackScreenshotRefs, getFeedbackWithProject } from "@/db/queries/site-feedback";
import { screenshotAt } from "@/lib/feedback/screenshots";

/**
 * One visitor-attached screenshot as an image, for an <img> in a chat update
 * (lib/loki/update-images.ts). The JSON sibling (../route.ts) serves the
 * inbox. Same gate: /api/feedback is excluded from the auth middleware for
 * the public ingest, so the session + ownership check here is the ONLY gate.
 */

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; n: string }> },
) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const { id, n } = await params;
  if (!isValidUuid(id) || !/^\d{1,2}$/.test(n)) return jsonError("Not found", 404);

  const row = await getFeedbackWithProject(userId, id);
  if (!row) return jsonError("Feedback not found", 404);
  const refs = await getFeedbackScreenshotRefs(row.ownerUserId, id);
  const shot = refs ? await screenshotAt(refs, Number(n)).catch(() => undefined) : null;
  if (shot === undefined)
    return jsonError("This screenshot cannot be loaded right now — try again", 503);
  if (!shot || !/^image\/(png|jpeg|webp)$/.test(shot.mimeType))
    return jsonError("No such screenshot", 404);

  return new NextResponse(new Uint8Array(shot.bytes), {
    headers: {
      "Content-Type": shot.mimeType,
      // Owner-only and immutable per row.
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
