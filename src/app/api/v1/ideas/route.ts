import { NextRequest, NextResponse } from "next/server";
import { keepIdea, listIdeas } from "@/db/queries/ideas";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { IDEA_TYPES, IDEA_WORDS_MAX } from "@/lib/ideas/rules";
import { getApiUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

const New = z.object({
  words: z.string().trim().min(2).max(IDEA_WORDS_MAX),
  projectId: z.string().uuid().nullable().optional(),
  type: z.enum(IDEA_TYPES).nullable().optional(),
});

/** GET /api/v1/ideas: the person's ideas, newest first (R30). */
export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  return jsonOk({ ideas: await listIdeas(userId) });
}

/** POST: keep one, in the person's words. */
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, New);
  if (body instanceof NextResponse) return body;
  if (body.projectId && !(await getProjectDossier(userId, body.projectId).catch(() => null)))
    return jsonError("That project is not one of yours.", 404);
  return jsonOk({ idea: await keepIdea({ userId, source: "typed", ...body }) }, { status: 201 });
}
