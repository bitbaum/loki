import { NextRequest, NextResponse } from "next/server";
import { changeIdea } from "@/db/queries/ideas";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { IDEA_STATUSES, IDEA_TYPES } from "@/lib/ideas/rules";
import { getApiUserId } from "@/lib/session";

const Change = z
  .object({
    projectId: z.string().uuid().nullable().optional(),
    type: z.enum(IDEA_TYPES).nullable().optional(),
    status: z.enum(IDEA_STATUSES).optional(),
    reason: z.string().trim().max(500).optional(),
    link: z
      .object({
        projectId: z.string().uuid(),
        slug: z.string().regex(/^[\w.-]{1,150}$/),
        item: z.string().regex(/^[A-Z]{1,3}\d{1,5}(\.\d{1,3})?[a-z]?$/),
      })
      .optional(),
  })
  .refine((c) => c.status !== "dropped" || Boolean(c.reason), {
    message: "Say why it is dropped.",
  })
  .refine((c) => (c.status === "in-plan") === Boolean(c.link), {
    message: "An idea in the plan names its item.",
  });

/** PATCH /api/v1/ideas/<id>: its project, type or status. There is no delete. */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(ctx.params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Change);
  if (body instanceof NextResponse) return body;
  for (const projectId of new Set([body.projectId, body.link?.projectId])) {
    if (projectId && !(await getProjectDossier(userId, projectId).catch(() => null)))
      return jsonError("That project is not one of yours.", 404);
  }
  const idea = await changeIdea(userId, id, body);
  return idea ? jsonOk({ idea }) : jsonError("Not found", 404);
}
