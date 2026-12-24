/**
 * Is this write Loki's own page speaking, or another site using the reader's
 * cookie?
 *
 * SameSite cookies do not answer that here: people's sites are served from
 * addresses under the same registrable domain as Loki, so a browser treats a
 * form on one of them as "same-site" and sends the session along. The browser
 * does say where a request came from, in Sec-Fetch-Site and Origin, and a page
 * cannot forge either. Run by the proxy before anything reads the session.
 *
 * Untouched: reads; a request with no cookie (nothing to ride on); a request
 * with an Authorization header (a runner, an app: a page cannot add one
 * without a permission Loki never gives); and a caller that is no browser and
 * sends neither header.
 */
import { isReadMethod } from "@/lib/auth/token-session";

export const CROSS_SITE_REFUSAL = "This request came from another website, so nothing was changed.";

function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
}

/** True when the write must be refused. `site` is Loki's own address. */
export function isCrossSiteWrite(req: { method: string; headers: Headers }, site: string): boolean {
  if (isReadMethod(req.method)) return false;
  const h = req.headers;
  if (!h.get("cookie") || h.get("authorization")) return false;

  const from = h.get("sec-fetch-site");
  if (from === "same-origin" || from === "none") return false;

  const origin = h.get("origin");
  // Neither header: not a browser that could be tricked.
  if (!from && !origin) return false;
  // "null" (a sandboxed page) and anything unreadable have no host: refused.
  const asked = hostOf(origin);
  return !asked || (asked !== hostOf(site) && asked !== h.get("host")?.toLowerCase());
}
