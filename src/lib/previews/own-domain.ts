/**
 * A folder site on the domain its owner bought (PRD R944). The control, the
 * check and the answers are the ones every site has (OwnDomainButton,
 * lib/site-domain-attach); only the box step differs, because a folder has no
 * row in the register: its address is one file (scripts/hetzner/attach-preview-host.sh).
 */
import { recordFolderSite } from "@/db/queries/folder-sites";
import { setPreviewDomain } from "@/lib/previews/host";
import type { FolderSite } from "@/lib/previews/site";
import { folderSiteRefusal } from "@/lib/previews/standing";
import { checkOwnDomain, recordSiteAddress, type OwnDomainResult } from "@/lib/site-domain-attach";
import { domainHeldBy } from "@/lib/site-domain-holder";

const command = (slug: string, domain: string | null) =>
  `bash scripts/hetzner/attach-preview-host.sh ${slug} ${domain ? `--domain ${domain}` : "--free"}`;

export async function setFolderSiteDomain(
  site: FolderSite,
  domain: string | null,
): Promise<OwnDomainResult | { status: "refused"; reason: string }> {
  if (domain) {
    const refusal = folderSiteRefusal("domain", site);
    if (refusal) return { status: "refused", reason: refusal };
    // Its www. comes along when it points here, so that has to be free as well.
    const self = { projectId: site.entityId };
    const held =
      (await domainHeldBy(domain, self)) ??
      (domain.startsWith("www.") ? null : await domainHeldBy(`www.${domain}`, self));
    if (held) return { status: "refused", reason: held };
    const check = await checkOwnDomain(domain, site.slug);
    if (!check.verdict.ready) return { status: "dns-not-ready", check };
  }
  const ran = await setPreviewDomain(site.slug, domain);
  if (!ran.ok) {
    if (ran.notPointing && domain)
      return { status: "dns-not-ready", check: await checkOwnDomain(domain, site.slug) };
    return { status: "failed", reason: ran.reason, command: command(site.slug, domain) };
  }
  await recordFolderSite(site.userId, site.entityId, { domain });
  await recordSiteAddress(
    { userId: site.userId, entityProjectId: site.entityId, userProjectId: site.userProjectId },
    ran.url,
    domain,
  );
  return {
    status: domain ? "attached" : "detached",
    liveUrl: ran.url,
    certificatePending: ran.certificatePending,
  };
}
