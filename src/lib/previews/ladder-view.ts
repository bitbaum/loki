/**
 * What the ladder on a folder site's page is drawn from (PRD R947), read once
 * on the server for the owner. The component adds words, never facts.
 */
import { getProjectPreviewCode } from "@/db/queries/preview-code";
import { previewCodeFor } from "@/lib/previews/access";
import { previewHostFor } from "@/lib/previews/address";
import { loadFolderSite } from "@/lib/previews/site";
import {
  folderSiteLadder,
  folderSiteRefusal,
  folderSiteStanding,
  type FolderSiteStanding,
} from "@/lib/previews/standing";

export type FolderSiteView = ReturnType<typeof folderSiteLadder> & {
  url: string;
  freeHost: string;
  ownDomain: string | null;
  /** What the gate asks for; null when no code is set. */
  code: string | null;
  standing: FolderSiteStanding;
  notes: number;
  online: boolean;
  closed: boolean;
  sent: boolean;
  repoUrl: string | null;
  mayExport: boolean;
  mayClose: boolean;
};

export async function getFolderSiteView(
  userId: string,
  entityId: string,
  repoUrl: string | null,
): Promise<FolderSiteView | null> {
  const site = await loadFolderSite(userId, entityId);
  if (!site) return null;
  const { facts } = site;
  const own = await getProjectPreviewCode({ userId, entityProjectId: entityId }).catch(() => null);
  return {
    ...folderSiteLadder(site),
    url: site.url,
    freeHost: previewHostFor(site.slug),
    ownDomain: facts.domain,
    code: previewCodeFor(own),
    standing: folderSiteStanding(site),
    notes: site.notes,
    online: Boolean(facts.publishedAt),
    closed: Boolean(facts.closedAt),
    sent: Boolean(facts.sentAt),
    repoUrl: site.hasRepo ? repoUrl : null,
    mayExport: folderSiteRefusal("app", site) === null,
    mayClose: folderSiteRefusal("close", site) === null,
  };
}
