/**
 * Which sites are rows, and where an unpublished one is shown. Pure: no
 * database, so the unit suite and the provisioning door can both import it.
 */
import type { SiteKind } from "@/lib/hosted-runner/new-site";

/** Kinds that are content only, and so become a row. */
export const DATA_SITE_KINDS: readonly SiteKind[] = ["client-site", "demo"];

export function isDataSiteKind(kind: SiteKind): boolean {
  return DATA_SITE_KINDS.includes(kind);
}

/** Where an unpublished version is shown. Matches the engine's SITES_PREVIEW_HOST. */
export function sitesPreviewHost(): string {
  const base = (process.env.LOKI_SITES_BASE_DOMAIN ?? "orangecat.ch").trim() || "orangecat.ch";
  return (process.env.LOKI_SITES_PREVIEW_HOST ?? `sites.${base}`).trim();
}

export function previewUrl(siteId: string): string {
  return `https://${sitesPreviewHost()}/${siteId}`;
}
