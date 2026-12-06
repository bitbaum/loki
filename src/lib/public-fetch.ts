/**
 * fetch() for a public web page whose address someone else chose: a site URL
 * a tenant saved (PATCH /api/atlas/site), the preview image that page names,
 * and every later re-probe of a stored URL. Without this, "check my site" is
 * a server-side request forgery: `http://127.0.0.1:18789` (the gateway),
 * `:2019` (Caddy's admin API), `169.254.169.254` (cloud metadata) or a LAN
 * address would be fetched by Loki's box on a stranger's behalf, and the
 * page's title and links shown back to them.
 *
 * The rules come from the endpoint guard (lib/models/endpoint-guard.ts) and
 * the one range table (lib/private-address.ts); nothing here is a second copy:
 * - what was typed: http(s) only, no credentials, no LAN-only name, no
 *   literal private, loopback, link-local or v4-mapped address, and a port
 *   that serves web pages (80, 443, or above 1024) and is not one of the
 *   box's own control ports;
 * - DNS: the name is resolved first and every answer must be public;
 * - the connection: made through the guarded dialer, which resolves again at
 *   connect time and refuses a private answer (the rebinding gap);
 * - redirects: followed by hand, at most MAX_REDIRECTS, and every hop goes
 *   through all of the above again, so a public page cannot bounce the
 *   request to 127.0.0.1.
 */
import {
  LOCAL_NAME,
  assertPublicHost,
  guardedDispatcher,
  looksLikeIp,
  type LookupLike,
} from "@/lib/models/endpoint-guard";
import { isPrivateAddress } from "@/lib/private-address";

/** The box's own control planes: never a web page, whatever the host. */
export const BLOCKED_PORTS: ReadonlySet<number> = new Set([18789, 2019]);
export const MAX_REDIRECTS = 5;

export type PublicUrlVerdict = { ok: true; url: URL } | { ok: false; reason: string };

function effectivePort(url: URL): number {
  if (url.port) return Number(url.port);
  return url.protocol === "https:" ? 443 : 80;
}

/** What a URL says about itself, before any network. Pure. */
export function checkPublicUrl(input: string | URL): PublicUrlVerdict {
  let url: URL;
  try {
    url = typeof input === "string" ? new URL(input) : new URL(input.toString());
  } catch {
    return { ok: false, reason: "Not a valid URL." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "Only http and https addresses can be checked." };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "Leave the username and password out of the URL." };
  }
  const port = effectivePort(url);
  if (BLOCKED_PORTS.has(port) || (port !== 80 && port !== 443 && port < 1024) || port > 65535) {
    return { ok: false, reason: "That port does not serve a public web page." };
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || LOCAL_NAME.test(host)) {
    return { ok: false, reason: "That address only works on a private network." };
  }
  if (looksLikeIp(host) && isPrivateAddress(host)) {
    return { ok: false, reason: "That address is private, so Loki will not fetch it." };
  }
  return { ok: true, url };
}

export class PublicFetchRefused extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "PublicFetchRefused";
  }
}

export interface PublicFetchDeps {
  /** DNS lookup (default: node:dns). */
  lookup?: LookupLike;
  /** The transport, called with redirect "manual" (default: undici through the guarded dialer). */
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
}

async function defaultFetch(url: string, init: RequestInit): Promise<Response> {
  const { fetch: undiciFetch } = await import("undici");
  const res = await undiciFetch(url, {
    ...(init as import("undici").RequestInit),
    dispatcher: await guardedDispatcher(),
  });
  return res as unknown as Response;
}

/**
 * Fetch a public page, following redirects by hand with every hop checked.
 * Returns the final response and the URL it came from. Throws
 * PublicFetchRefused for an address it will not touch; network errors
 * propagate as they would from fetch().
 */
export async function fetchPublicUrl(
  input: string,
  init: RequestInit = {},
  deps: PublicFetchDeps = {},
): Promise<{ response: Response; url: string }> {
  const doFetch = deps.fetchImpl ?? defaultFetch;
  let current = input;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const verdict = checkPublicUrl(current);
    if (!verdict.ok) throw new PublicFetchRefused(verdict.reason);
    const host = verdict.url.hostname.replace(/^\[|\]$/g, "");
    if (!looksLikeIp(host)) {
      try {
        await assertPublicHost(host, deps.lookup);
      } catch (error) {
        throw new PublicFetchRefused((error as Error).message);
      }
    }
    const response = await doFetch(verdict.url.toString(), { ...init, redirect: "manual" });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => {});
      current = new URL(location, verdict.url).toString();
      continue;
    }
    return { response, url: verdict.url.toString() };
  }
  throw new PublicFetchRefused("Too many redirects.");
}
