/**
 * A new site that is a ROW, not a repository (ADR-0001 D5).
 *
 * The old path for a site — `hosted_new_site` → new-site.sh — creates a
 * GitHub repository, an apps.conf row, a port, a systemd unit, a Caddy vhost
 * and a deploy: minutes, and a CI run per site. A site that is only content
 * needs none of that. This makes a Loki project and a `sites` row with its
 * version 1, in one request, and returns the preview address, which answers
 * at once because the engine reads the row.
 *
 * Apps (`client-app`, `product`, `infra`) keep the repository path: an app
 * has code of its own.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { sites, userProjects } from "@/db/schema";
import { createSite } from "@/db/queries/sites";
import { createUserProject } from "@/db/queries/user-projects";
import { readAppsConf } from "@/lib/register/apps-conf";
import { projectRefusal } from "@/lib/project-room";
import { checkSiteSlug } from "@/lib/sites/address";
import { skeletonSpec } from "@/lib/sites/skeleton";
import { previewUrl } from "@/lib/sites/kinds";

export { DATA_SITE_KINDS, dataSitesEnabled, isDataSiteKind, previewUrl } from "@/lib/sites/kinds";

export type CreateDataSiteResult =
  | { ok: true; siteId: string; projectId: string; previewUrl: string; host: string }
  | { ok: false; status: number; error: string };

export async function createDataSite(
  userId: string,
  req: { slug: string; title: string; spec?: unknown; note?: string },
  opts: { baseDomain: string; existingProjectId?: string },
): Promise<CreateDataSiteResult> {
  // Refuse a bad or taken address BEFORE a project exists, so a refusal
  // leaves nothing behind.
  const slug = checkSiteSlug(req.slug, readAppsConf(), opts.baseDomain);
  if (!slug.ok) return { ok: false, status: 400, error: slug.reason };
  const [taken] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, slug.slug));
  if (taken)
    return { ok: false, status: 409, error: `"${slug.slug}" already belongs to another site` };

  const full = opts.existingProjectId ? null : await projectRefusal(userId);
  if (full) return { ok: false, status: 403, error: full };

  const project = opts.existingProjectId
    ? await db.query.userProjects.findFirst({
        where: and(eq(userProjects.id, opts.existingProjectId), eq(userProjects.userId, userId)),
      })
    : await createUserProject({
        userId,
        name: req.title,
        description: `Website — ${req.slug}.${opts.baseDomain}`,
      });
  if (!project) return { ok: false, status: 404, error: "Project not found." };
  const created = await createSite(
    {
      slug: slug.slug,
      projectId: project.id,
      spec: req.spec ?? skeletonSpec(req.title),
      createdBy: userId,
      note: req.note ?? "Started",
    },
    { singleSiteForProject: Boolean(opts.existingProjectId) },
  );
  if (!created.ok) {
    // Lost a race for the address between the check and the insert.
    if (!opts.existingProjectId)
      await db
        .delete(userProjects)
        .where(eq(userProjects.id, project.id))
        .catch(() => {});
    const error =
      created.reason === "spec"
        ? created.issues.map((i) => `${i.path}: ${i.message}`).join("; ")
        : created.message;
    return { ok: false, status: created.reason === "taken" ? 409 : 400, error };
  }
  const url = previewUrl(created.site.id);
  return {
    ok: true,
    siteId: created.site.id,
    projectId: project.id,
    previewUrl: url,
    host: `${slug.slug}.${opts.baseDomain}`,
  };
}
