import { notFound } from "next/navigation";
import { SiteBirth } from "@/components/sites/SiteBirth";
import { getSiteWithOwner } from "@/db/queries/sites";
import { loadBirthData } from "@/lib/sites/birth-data";
import { requirePageUserId } from "@/lib/session";
import { isValidUuid } from "@/lib/utils";

export const metadata = { title: "Your site" };

/** Watching a site Loki writes come into the world, then changing and publishing it. */
export default async function SitePage({ params }: { params: Promise<{ siteId: string }> }) {
  const userId = await requirePageUserId();
  const { siteId } = await params;
  if (!isValidUuid(siteId)) notFound();
  const found = await getSiteWithOwner(siteId);
  if (!found || found.ownerId !== userId || found.site.state === "deleted") notFound();
  const initial = await loadBirthData(found.site, userId);
  return (
    <div className="app-page mx-auto max-w-7xl">
      <SiteBirth siteId={siteId} initial={initial} />
    </div>
  );
}
