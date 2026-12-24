/**
 * Does something else already answer on this host? One question for every way
 * a site gets its own domain: a site that is a row (api/sites/[siteId]/domains)
 * and a site that is a folder (lib/previews/own-domain.ts).
 */
import { folderSiteOnDomain } from "@/db/queries/folder-sites";
import { siteDomainOwner } from "@/db/queries/sites";
import { readAppsConf } from "@/lib/register/apps-conf";
import { studioRepoRoot } from "@/lib/site-cd-local";

/** The sentence that says who has it, or null when the host is free. */
export async function domainHeldBy(
  host: string,
  self: { siteId?: string; projectId?: string },
): Promise<string | null> {
  const app = [...readAppsConf(studioRepoRoot()), ...readAppsConf()].find((a) =>
    a.domains.includes(host),
  );
  if (app) return `${host} is already the address of ${app.name}.`;
  const [site, folder] = await Promise.all([siteDomainOwner(host), folderSiteOnDomain(host)]);
  if ((site && site !== self.siteId) || (folder && folder !== self.projectId))
    return `${host} is already another site's address.`;
  return null;
}
