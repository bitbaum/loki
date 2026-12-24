import { NextResponse, type NextRequest } from "next/server";
import { liveCheckPicture } from "@/db/queries/live-checks";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { jsonError } from "@/lib/api/route-helpers";
import { getSessionUserId } from "@/lib/session";
import { isValidUuid } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** GET ?at=phone|computer: the picture a check kept, for the project's people. */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; check: string }> },
) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const { id, check } = await params;
  if (!isValidUuid(id) || !isValidUuid(check)) return jsonError("Not found", 404);
  if (!(await getProjectDossier(userId, id).catch(() => null))) return jsonError("Not found", 404);
  const at = req.nextUrl.searchParams.get("at") === "computer" ? "computer" : "phone";
  const picture = await liveCheckPicture(id, check, at);
  if (!picture) return jsonError("Not found", 404);
  return new NextResponse(new Uint8Array(Buffer.from(picture, "base64")), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
