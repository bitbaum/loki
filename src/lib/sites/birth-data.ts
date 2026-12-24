/**
 * What the watch page shows (SiteBirth.tsx), in one read: the latest build and
 * its steps, the versions, what is public and where, the changes left, and the
 * repository once it has one. The API polls it; the page renders it first.
 */
import { listSiteBuilds } from "@/db/queries/site-builds";
import { getSiteVersionBody, listSiteVersions } from "@/db/queries/sites";
import { getUserProject } from "@/db/queries/user-projects";
import type { Site } from "@/db/schema";
import type { SiteBirthData } from "@/components/sites/SiteBirth";
import type { SiteSpec } from "@bitbaum/sitekit";
import { contactOf, missingContact } from "@/lib/sites/contact";
import { retryableFirstBuild } from "@/lib/sites/build-run";
import { changesLeft, currentSiteBuild } from "@/lib/sites/first-site";
import { isUnwritten } from "@/lib/sites/skeleton";
import { previewSitePath, publicSiteUrl } from "@/lib/sites/served";

export async function loadBirthData(site: Site, userId: string): Promise<SiteBirthData> {
  const build = await currentSiteBuild(site.id);
  const [versions, left, project, body, builds] = await Promise.all([
    listSiteVersions(site.id),
    changesLeft(userId, site.id),
    getUserProject(site.projectId, userId),
    build?.status === "running" ? null : getSiteVersionBody(site.id),
    build?.status === "failed" ? listSiteBuilds(site.id) : [],
  ]);
  return {
    site: {
      id: site.id,
      slug: site.slug,
      state: site.state,
      projectId: site.projectId,
      name: project?.name ?? site.slug,
      previewPath: previewSitePath(site.id),
      publicUrl: publicSiteUrl(site.slug),
      previewN: versions.find((v) => v.id === site.previewVersionId)?.n ?? null,
      publishedN: versions.find((v) => v.id === site.publishedVersionId)?.n ?? null,
    },
    build: build
      ? {
          id: build.id,
          kind: build.kind,
          status: build.status,
          request: build.request,
          steps: build.steps,
          error: build.error,
        }
      : null,
    versions: versions.map((v) => ({ n: v.n, note: v.note, createdAt: v.createdAt.toISOString() })),
    unwritten: body ? isUnwritten(body.spec as SiteSpec) : false,
    canRetry: retryableFirstBuild(builds) !== null,
    changesLeft: left,
    repo: project?.gitUrl ? { url: project.gitUrl } : null,
    contact: body
      ? {
          has: contactOf(body.spec as SiteSpec),
          missing: missingContact(body.spec as SiteSpec),
        }
      : null,
  };
}
