/**
 * Where a data site is shown, today.
 *
 * ADR-0001 puts every site on the sites ENGINE (bitbaum/sites), a process of
 * its own, at `<slug>.orangecat.ch`. The engine is built but not yet deployed
 * (SITES_STATUS.md: it needs the box's wildcard and the owner's hands). Until
 * then Loki serves a site's pages itself, from the same rows, at
 * `/s/<slug>/` (published) and `/site-preview/<id>/` (the latest version) —
 * script-free and sandboxed (lib/sites/render/html.tsx), so a site cannot act
 * on Loki's origin. ADR-0001 "Decisions taken since" records this interim.
 *
 * LOKI_SITES_ENGINE_LIVE=1 is the switch for the day the engine answers: the
 * public address becomes the engine's host, and Loki's `/s/<slug>` sends a
 * visitor there (308), so a link shared before keeps working.
 */
import { APP_URL } from "@/config/brand";
import { sitesBaseDomain } from "@/lib/site-cd";

export function sitesEngineLive(env: Record<string, string | undefined> = process.env): boolean {
  return env.LOKI_SITES_ENGINE_LIVE?.trim() === "1";
}

/** Loki's own address (production, or this server when it is not). */
export function lokiOrigin(env: Record<string, string | undefined> = process.env): string {
  return (env.NEXTAUTH_URL ?? env.APP_URL ?? APP_URL).replace(/\/+$/, "");
}

export function engineSiteUrl(slug: string): string {
  return `https://${slug}.${sitesBaseDomain()}`;
}

/** The address anyone can open once a site is published. */
export function publicSiteUrl(
  slug: string,
  env: Record<string, string | undefined> = process.env,
): string {
  return sitesEngineLive(env) ? engineSiteUrl(slug) : `${lokiOrigin(env)}/s/${slug}`;
}

/** Path (on Loki) of a site's published pages. */
export const publishedSitePath = (slug: string) => `/s/${slug}`;

/** Path (on Loki) of a site's latest version, for its owner and whoever they share the id with. */
export const previewSitePath = (siteId: string) => `/site-preview/${siteId}`;
