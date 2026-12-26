import { NextResponse, type NextRequest } from "next/server";
import { answerSuggestion } from "@/db/queries/prd-suggestion-answers";
import { planPlace } from "@/db/queries/prd-item-revisions";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { prdEditor } from "@/lib/prd/route-access";

const Body = z.object({
  slug: z.string().regex(/^[\w.-]{1,150}$/),
  key: z.string().regex(/^[0-9a-z]{1,40}$/),
  answer: z.enum(["accepted", "not-this"]),
});

/**
 * POST /api/v1/projects/:id/prd/suggestions {slug,key,answer}: what a person
 * answers to one of the build's suggestions (R5.5). It changes no PRD; it is
 * not shown to them again unless its words change.
 *
 * Auth: the browser's cookie session of someone who may change the project.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const who = await prdEditor(params);
  if (who instanceof NextResponse) return who;
  const place = planPlace(who.reader, body.slug);
  if (!place) return jsonError("Not found", 404, { code: "not-found" });
  await answerSuggestion({ ...body, userId: who.userId, repoPath: place.repoPath });
  return jsonOk({ answer: body.answer });
}
