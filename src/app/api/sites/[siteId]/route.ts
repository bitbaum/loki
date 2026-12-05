/** GET /api/sites/[siteId] — the site, its addresses and its version history. */
import { NextResponse } from "next/server";
import { listSiteVersions } from "@/db/queries/sites";
import { previewUrl } from "@/lib/sites/data-site";
import { requireSiteOwner } from "@/lib/sites/owner";
import { sitesBaseDomain } from "@/lib/site-cd";

export async function GET(_req: Request, { params }: { params: Promise<{ siteId: string }> }) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  const { site } = owned;
  const versions = await listSiteVersions(site.id);
  return NextResponse.json({
    site: {
      id: site.id,
      slug: site.slug,
      state: site.state,
      noindex: site.noindex,
      previewVersionId: site.previewVersionId,
      publishedVersionId: site.publishedVersionId,
      previewUrl: previewUrl(site.id),
      url: `https://${site.slug}.${sitesBaseDomain()}`,
    },
    versions,
  });
}
