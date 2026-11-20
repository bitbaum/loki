/**
 * Creating a data site: one transaction, two rows, nothing served yet.
 *
 * The site and its version 1 are written together so no reader can ever see
 * a site with nothing to render. Both checks run first, outside the
 * transaction: the address against the register (lib/sites/address.ts) and
 * the content against sitekit (lib/sites/version.ts). A refusal says which
 * field was wrong; it is never "repaired" into something else.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sites, siteVersions, type Site, type SiteVersion } from "@/db/schema";
import { isUniqueViolation } from "@/lib/api/route-helpers";
import { readAppsConf, type HostedApp } from "@/lib/register/apps-conf";
import { sitesBaseDomain } from "@/lib/site-cd";
import { checkSiteSlug } from "@/lib/sites/address";
import { SITEKIT_VERSION, checkSiteSpec, type SpecIssue } from "@/lib/sites/version";

export type CreateSiteInput = {
  slug: string;
  projectId: string;
  spec: unknown;
  /** The person creating it; null when an agent run does (then pass runId). */
  createdBy: string | null;
  runId?: string | null;
  note?: string;
};

export type CreateSiteResult =
  | { ok: true; site: Site; version: SiteVersion }
  | { ok: false; reason: "slug"; message: string }
  | { ok: false; reason: "taken"; message: string }
  | { ok: false; reason: "spec"; issues: SpecIssue[] };

export async function createSite(
  input: CreateSiteInput,
  opts: { apps?: readonly HostedApp[]; base?: string } = {},
): Promise<CreateSiteResult> {
  const slug = checkSiteSlug(
    input.slug,
    opts.apps ?? readAppsConf(),
    opts.base ?? sitesBaseDomain(),
  );
  if (!slug.ok) return { ok: false, reason: "slug", message: slug.reason };

  const spec = checkSiteSpec(input.spec);
  if (!spec.ok) return { ok: false, reason: "spec", issues: spec.issues };

  try {
    return await db.transaction(async (tx) => {
      const [site] = await tx
        .insert(sites)
        .values({ slug: slug.slug, projectId: input.projectId })
        .returning();
      const [version] = await tx
        .insert(siteVersions)
        .values({
          siteId: site.id,
          n: 1,
          spec: spec.spec,
          sitekitVersion: SITEKIT_VERSION,
          note: input.note ?? "First version",
          createdBy: input.createdBy,
          runId: input.runId ?? null,
        })
        .returning();
      const [withPreview] = await tx
        .update(sites)
        .set({ previewVersionId: version.id, updatedAt: new Date() })
        .where(eq(sites.id, site.id))
        .returning();
      return { ok: true as const, site: withPreview, version };
    });
  } catch (e) {
    if (isUniqueViolation(e)) {
      return {
        ok: false,
        reason: "taken",
        message: `"${slug.slug}" already belongs to another site`,
      };
    }
    throw e;
  }
}
