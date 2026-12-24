/**
 * Atlas probe — turns a URL into the facts the Atlas shows: is it up, what is
 * it called, what does it look like, and who does it link to.
 *
 * Parsing is deliberately separate from fetching. `parseSiteHtml` is pure, so
 * the fragile part (metadata extraction across inconsistent real-world markup)
 * is unit-tested without a network. `probeSite` only adds I/O.
 *
 * No HTML-parser dependency: we read <title>, <meta>, and <a href> only. A DOM
 * parser would be a heavier tool than the job needs (KISS) — but tag scanning,
 * not naive regex over the whole document, because attribute order varies.
 */

import { decodeEntities } from "@/lib/escape-html";
import { fetchPublicUrl, PublicFetchRefused, type PublicFetchDeps } from "@/lib/public-fetch";
import { notCheckedError } from "@/lib/site-down";

export type ParsedSite = {
  title: string | null;
  description: string | null;
  previewImageUrl: string | null;
  /** Distinct external hosts linked from this page, lowercased, no port. */
  outboundHosts: string[];
  /**
   * Distinct same-site paths linked from this page — the site's own navigation,
   * read off the page rather than hand-listed. This is what makes a site map
   * self-maintaining: ship a new page with a nav link and it appears here on the
   * next check; delete one and it disappears. A hand-written list rots silently.
   *
   * One level deep by design: the homepage's own links are the site's answer to
   * "where can you go from here", which is exactly what a guide needs. Crawling
   * further would turn a 15-site check into thousands of requests.
   */
  internalPaths: string[];
};

export type SiteProbeResult = ParsedSite & {
  requestedUrl: string;
  finalUrl: string | null;
  statusCode: number | null;
  ok: boolean;
  responseMs: number;
  /**
   * Whether `previewImageUrl` actually serves an image.
   *
   * `null` when the page declares no preview at all — the three states are
   * "none declared", "declared and works", "declared and broken", and they need
   * different fixes. Reading the tag alone conflates the last two: four fleet
   * sites pointed og:image at a domain with no DNS record, so they advertised a
   * preview and shared as a blank rectangle, and every check that only looked
   * for the tag called them fine.
   */
  previewOk: boolean | null;
  error: string | null;
};

/** Only the <head> matters for metadata, and bodies can be megabytes. */
const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 10_000;
/** The preview check is a secondary fact — never let it dominate a run. */
const PREVIEW_TIMEOUT_MS = 8_000;

/** Parse `key="value"` / `key='value'` / `key=value` pairs from one tag. */
function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag)) !== null) {
    const value = m[3] ?? m[4] ?? m[5] ?? "";
    attrs[m[1].toLowerCase()] = decodeEntities(value.trim());
  }
  return attrs;
}

function clean(value: string | undefined | null, max: number): string | null {
  if (!value) return null;
  const collapsed = value.replace(/\s+/g, " ").trim();
  if (!collapsed) return null;
  return collapsed.length > max ? collapsed.slice(0, max) : collapsed;
}

/** Absolute URL or null — a relative og:image is useless to an <img> elsewhere. */
function absolutize(value: string | null, base: string): string | null {
  if (!value) return null;
  try {
    return new URL(value, base).toString();
  } catch {
    return null;
  }
}

/** Assets are not destinations — a site map full of .png and .css is noise. */
const ASSET_EXT =
  /\.(png|jpe?g|gif|svg|webp|avif|ico|css|js|mjs|json|xml|txt|pdf|zip|woff2?|ttf|mp4|webm|rss)$/i;
const MAX_PATHS = 120;

/**
 * Same-site path, normalized to what a person would call "a page": no query, no
 * fragment, no trailing slash. `/pricing?ref=x#plans` and `/pricing/` are the
 * same destination, and listing them separately would triple the map.
 */
function pathOf(value: string, base: string): string | null {
  try {
    const url = new URL(value, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (ASSET_EXT.test(url.pathname)) return null;
    const path = url.pathname.replace(/\/+$/, "");
    return path === "" ? "/" : path;
  } catch {
    return null;
  }
}

function hostOf(value: string, base: string): string | null {
  try {
    const url = new URL(value, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function parseSiteHtml(html: string, baseUrl: string): ParsedSite {
  const metas: Record<string, string> = {};
  const metaRe = /<meta\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = metaRe.exec(html)) !== null) {
    const attrs = parseAttributes(m[0]);
    const key = (attrs["property"] ?? attrs["name"] ?? attrs["itemprop"] ?? "").toLowerCase();
    const content = attrs["content"];
    // First occurrence wins: pages sometimes repeat og:image for a gallery, and
    // the first is the one crawlers treat as canonical.
    if (key && content !== undefined && metas[key] === undefined) metas[key] = content;
  }

  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title =
    clean(metas["og:title"], 200) ?? clean(titleTag ? decodeEntities(titleTag[1]) : null, 200);

  const description =
    clean(metas["og:description"], 400) ??
    clean(metas["description"], 400) ??
    clean(metas["twitter:description"], 400);

  const previewImageUrl = absolutize(
    clean(metas["og:image"], 1000) ??
      clean(metas["og:image:url"], 1000) ??
      clean(metas["twitter:image"], 1000),
    baseUrl,
  );

  const ownHost = hostOf(baseUrl, baseUrl);
  const hosts = new Set<string>();
  const paths = new Set<string>();
  const anchorRe = /<a\b[^>]*>/gi;
  while ((m = anchorRe.exec(html)) !== null) {
    const href = parseAttributes(m[0])["href"];
    if (!href) continue;
    const host = hostOf(href, baseUrl);
    if (!host) continue;
    if (host !== ownHost) {
      hosts.add(host);
      continue;
    }
    const path = pathOf(href, baseUrl);
    if (path) paths.add(path);
  }

  return {
    title,
    description,
    previewImageUrl,
    outboundHosts: [...hosts].sort(),
    internalPaths: [...paths].sort().slice(0, MAX_PATHS),
  };
}

/**
 * Does this response actually hand a crawler an image?
 *
 * Pure, so the rule is testable without a network. Deliberately strict about
 * the content type: Slack, Telegram and the Facebook/OpenGraph scrapers all
 * discard a preview whose response is not `image/*`, so a 200 that returns an
 * HTML error page is a broken preview even though the fetch "succeeded" — which
 * is exactly how one fleet site hid a 404 behind a healthy-looking tag.
 */
export function isImageResponse(status: number, contentType: string | null): boolean {
  if (status < 200 || status >= 400) return false;
  return (contentType ?? "").trim().toLowerCase().startsWith("image/");
}

/**
 * Fetch the declared preview far enough to learn whether it is really an image.
 * Ranged so a large PNG costs a few bytes; servers that ignore Range just send
 * the body and the timeout caps the damage.
 */
export async function verifyPreviewImage(
  imageUrl: string,
  deps: PublicFetchDeps = {},
): Promise<boolean> {
  try {
    // The page chose this address: public only, every redirect re-checked
    // (lib/public-fetch.ts). A refused address is a broken preview.
    const { response } = await fetchPublicUrl(
      imageUrl,
      {
        signal: AbortSignal.timeout(PREVIEW_TIMEOUT_MS),
        headers: {
          "user-agent": "LokiAtlas/1.0 (+https://loki.orangecat.ch)",
          range: "bytes=0-0",
        },
        cache: "no-store",
      },
      deps,
    );
    // Cancel the body: we only needed the status line and headers.
    await response.body?.cancel();
    return isImageResponse(response.status, response.headers.get("content-type"));
  } catch {
    // DNS failure, TLS error, timeout — all mean a crawler gets nothing.
    return false;
  }
}

/**
 * Does this answer mean the site is up? 401 is a site that asks for its access
 * code, as every private preview does; 403 and 429 are a site that will not
 * talk to a robot. All three are running. Calling a 401 down put three working
 * sites at the top of Projects in red (24 Dec 2026).
 */
export function isUpStatus(status: number): boolean {
  return status < 400 || status === 401 || status === 403 || status === 429;
}

/**
 * Probe a URL someone saved. Public addresses only, every redirect re-checked
 * (lib/public-fetch.ts): a private, loopback or metadata target is refused
 * before anything is fetched, and reported as the probe's error.
 */
export async function probeSite(url: string, deps: PublicFetchDeps = {}): Promise<SiteProbeResult> {
  const started = Date.now();
  const base: SiteProbeResult = {
    requestedUrl: url,
    finalUrl: null,
    statusCode: null,
    ok: false,
    responseMs: 0,
    title: null,
    description: null,
    previewImageUrl: null,
    previewOk: null,
    outboundHosts: [],
    internalPaths: [],
    error: null,
  };

  let response: Response;
  let finalUrl: string;
  try {
    ({ response, url: finalUrl } = await fetchPublicUrl(
      url,
      {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "user-agent": "LokiAtlas/1.0 (+https://loki.orangecat.ch)" },
        cache: "no-store",
      },
      deps,
    ));
  } catch (e) {
    const error = e instanceof Error ? e.message : "fetch failed";
    // Loki's own guard would not connect: the site was never asked, so this
    // says nothing about whether it is up.
    const neverAsked = e instanceof PublicFetchRefused && e.kind === "guard";
    return {
      ...base,
      responseMs: Date.now() - started,
      error: neverAsked ? notCheckedError(error) : error,
    };
  }

  const result: SiteProbeResult = {
    ...base,
    finalUrl,
    statusCode: response.status,
    ok: isUpStatus(response.status),
    responseMs: Date.now() - started,
  };

  // A 500 page still has a <title> worth showing ("Application error"), so parse
  // regardless of status — but only when the body is actually HTML.
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("html")) return result;

  try {
    const html = (await response.text()).slice(0, MAX_BYTES);
    const parsed = parseSiteHtml(html, result.finalUrl ?? url);
    // A declared preview is a claim, not a fact — check it before repeating it.
    const previewOk = parsed.previewImageUrl
      ? await verifyPreviewImage(parsed.previewImageUrl, deps)
      : null;
    return { ...result, ...parsed, previewOk };
  } catch (e) {
    return { ...result, error: e instanceof Error ? e.message : "body read failed" };
  }
}
