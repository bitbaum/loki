import { NextResponse } from "next/server";
import { getProjectCore } from "@/db/queries/projects";
import { latestSiteReview, reviewEvents } from "@/db/queries/site-reviews";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import { jsonError, jsonOk, readIdParam } from "@/lib/api/route-helpers";
import { projectSiteView } from "@/lib/project-site";
import { getSessionUserId } from "@/lib/session";

/**
 * GET /api/v1/projects/:id/site — a project's Site tab (redesign PRD 6.4):
 * its live address, the pages of the last walk through it and what was found.
 *
 * Auth: the browser's cookie session. Authorization is per object and to the
 * owner: a walk can ask for fixes, so its findings are read as the account
 * that owns the project. Any other project answers 404, the same as one that
 * does not exist.
 *
 * Response: `{ ok: true, site: ProjectSiteView }` (src/lib/project-site.ts).
 * Read-only.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;

  const project = await getProjectCore(userId, idOrResp).catch(() => null);
  if (!project) return jsonError("Not found", 404, { code: "not-found" });

  const [registered, review] = await Promise.all([
    getUserProjectByEntityId(userId, idOrResp),
    latestSiteReview(userId, idOrResp),
  ]);
  const events = review ? await reviewEvents(userId, review.id) : [];
  return jsonOk({
    site: projectSiteView({
      liveUrl: registered?.liveUrl ?? null,
      review: review
        ? {
            id: review.id,
            status: review.status,
            updatedAt: review.updatedAt.toISOString(),
            coverage: review.coverage,
            findings: events
              .filter((event) => event.kind === "finding" && event.finding)
              .map((event) => ({
                id: event.id,
                title: event.finding!.title,
                category: event.finding!.category,
                fixRequestedAt: event.fixRequestedAt?.toISOString() ?? null,
              })),
          }
        : null,
    }),
  });
}
