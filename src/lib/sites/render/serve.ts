/**
 * Answering a request for a page of a data site Loki serves (lib/sites/served.ts).
 * One function for both routes, so the published site and its preview cannot
 * drift apart in how they render, cache or sandbox.
 */
import { getSiteBySlug, getSiteVersionBody, getSiteWithOwner } from "@/db/queries/sites";
import { isValidUuid } from "@/lib/utils";
import { SITE_CARD, siteCard } from "@/lib/sites/render/card";
import { renderSitePage, sitePageHeaders } from "@/lib/sites/render/html";
import {
  engineSiteUrl,
  lokiOrigin,
  previewSitePath,
  publishedSitePath,
  sitesEngineLive,
} from "@/lib/sites/served";

const NOT_FOUND = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not found</title><meta name="robots" content="noindex"></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#111"><h1 style="font-size:1.5rem">This page is not here</h1><p>The site may not be published, or the address is wrong.</p></body></html>`;

function notFound(): Response {
  return new Response(NOT_FOUND, {
    status: 404,
    headers: sitePageHeaders({ noindex: true, cache: "no-store" }),
  });
}

function pagePath(path: string[] | undefined): string | null {
  const parts = (path ?? []).filter(Boolean);
  if (parts.length > 1) return null;
  const one = parts[0] ?? "";
  return /^[a-z0-9-]*$/.test(one) ? one : null;
}

/** GET /s/<slug>/<page>: the published version, or 404. */
export async function servePublishedSite(
  slug: string,
  path: string[] | undefined,
): Promise<Response> {
  const card = path?.length === 1 && path[0] === SITE_CARD;
  const p = card ? "" : pagePath(path);
  if (p === null || !/^[a-z0-9-]{1,63}$/.test(slug)) return notFound();
  const site = await getSiteBySlug(slug);
  if (!site || site.state !== "published" || !site.publishedVersionId) return notFound();
  if (sitesEngineLive()) {
    return Response.redirect(`${engineSiteUrl(slug)}/${p}`, 308);
  }
  const version = await getSiteVersionBody(site.id, { id: site.publishedVersionId });
  if (!version) return notFound();
  if (card) return (await siteCard(version)) ?? notFound();
  const page = await renderSitePage({
    spec: version.spec,
    theme: version.theme,
    settings: version.settings,
    path: p,
    basePath: publishedSitePath(slug),
    cardUrl: `${lokiOrigin()}${publishedSitePath(slug)}/${SITE_CARD}`,
    noindex: site.noindex,
  });
  if (!page.ok) return notFound();
  return new Response(page.html, {
    status: 200,
    headers: sitePageHeaders({ noindex: site.noindex, cache: "short" }),
  });
}

/**
 * GET /site-preview/<id>/<page>[?v=n]: the latest version (or version n), at
 * the site's unguessable id, never indexed. Anyone holding the id can open it,
 * as with the engine's preview host (ADR-0001 D3): that is how the owner shows
 * a friend before publishing.
 */
export async function serveSitePreview(
  siteId: string,
  path: string[] | undefined,
  search: URLSearchParams,
): Promise<Response> {
  const card = path?.length === 1 && path[0] === SITE_CARD;
  const p = card ? "" : pagePath(path);
  if (p === null || !isValidUuid(siteId)) return notFound();
  const found = await getSiteWithOwner(siteId);
  if (!found || found.site.state === "deleted") return notFound();
  const n = Number(search.get("v"));
  const version = await getSiteVersionBody(siteId, Number.isInteger(n) && n > 0 ? { n } : {});
  if (!version) return notFound();
  if (card) return (await siteCard(version)) ?? notFound();
  const published =
    found.site.state === "published" && found.site.publishedVersionId === version.id;
  const page = await renderSitePage({
    spec: version.spec,
    theme: version.theme,
    settings: version.settings,
    path: p,
    basePath: previewSitePath(siteId),
    cardUrl: `${lokiOrigin()}${previewSitePath(siteId)}/${SITE_CARD}`,
    banner:
      search.get("bare") === "1"
        ? undefined
        : published
          ? undefined
          : `Preview of version ${version.n} — not public yet`,
    noindex: true,
  });
  if (!page.ok) return notFound();
  return new Response(page.html, {
    status: 200,
    headers: sitePageHeaders({ noindex: true, cache: "no-store" }),
  });
}
