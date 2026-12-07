/**
 * fetch() for a public web page whose address someone else chose: a site URL
 * a tenant saved (PATCH /api/atlas/site), the preview image that page names,
 * every later re-probe of a stored URL, the live page a fix is checked on
 * (feedback/verify-live), the links the concierge hands a visitor
 * (widget-chat/reachable) and the site consultation (site-consult). Without
 * this, "check my site" is a server-side request forgery: `127.0.0.1:18789`
 * (the gateway), `:2019` (Caddy's admin API), `169.254.169.254` (cloud
 * metadata), a LAN address or the box's own public address on a side port
 * (`167.233.22.31:33081` answered on 2026-12-06) would be fetched by Loki's
 * box on a stranger's behalf, and the page shown back to them.
 *
 * The rules come from the endpoint guard (lib/models/endpoint-guard.ts) and
 * the one range table (lib/private-address.ts); nothing here is a second copy:
 * - what was typed: http(s) only, no credentials, no LAN-only name, port 80
 *   or 443 only, and no literal private, loopback, link-local address (nor
 *   one carried inside an IPv6: mapped, NAT64, 6to4, IPv4-compatible) and
 *   none of the box's own public addresses;
 * - DNS: the name is resolved first and every answer must be public and not
 *   the box itself (judgePublicAnswers);
 * - the connection: made through the guarded dialer with the same judge,
 *   which resolves again at connect time (the rebinding gap);
 * - redirects: followed by hand, at most MAX_REDIRECTS, and every hop goes
 *   through all of the above again, so a public page cannot bounce the
 *   request to 127.0.0.1.
 *
 * One exception, on purpose: a name under the fleet's own site domain
 * (FLEET_SITE_SUFFIX) may resolve to the box. Every fleet site
 * (kivvi.orangecat.ch, …) is served from the box by Caddy on 80/443, which is
 * exactly what any visitor reaches; refusing them would blind the Atlas, the
 * fix check and the concierge to the fleet's own sites. A literal box address,
 * or any other name pointing at the box, is refused.
 */
import {
  LOCAL_NAME,
  assertPublicHost,
  guardedDispatcher,
  looksLikeIp,
  type LookupLike,
} from "@/lib/models/endpoint-guard";
import { embeddedIpv4, isPrivateAddress, parseIpv6 } from "@/lib/private-address";

/** The only ports a public web page is fetched on. */
export const ALLOWED_PORTS: ReadonlySet<number> = new Set([80, 443]);
export const MAX_REDIRECTS = 5;

/** The box's own public IPv4 addresses: never fetched by address. */
export const OWN_PUBLIC_ADDRESSES: ReadonlySet<string> = new Set([
  "167.233.22.31",
  "188.245.155.231",
]);

/** The fleet's site domain: names under it may resolve to the box (see above). */
export const FLEET_SITE_SUFFIX = "orangecat.ch";

export function isFleetSiteHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return h === FLEET_SITE_SUFFIX || h.endsWith(`.${FLEET_SITE_SUFFIX}`);
}

/** Is this IP one of the box's own public addresses, in any spelling? */
export function isOwnPublicAddress(ip: string): boolean {
  // LOKI_SITES_IP is the sites box's address where it is set (lib/site-domain.ts).
  const extra = process.env.LOKI_SITES_IP?.trim();
  const own = extra ? new Set([...OWN_PUBLIC_ADDRESSES, extra]) : OWN_PUBLIC_ADDRESSES;
  const addr = ip
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!addr.includes(":")) return own.has(addr);
  const groups = parseIpv6(addr);
  const v4 = groups ? embeddedIpv4(groups) : null;
  return v4 !== null && own.has(v4);
}

/** An address a public fetch never connects to. */
export function isRefusedAddress(ip: string): boolean {
  return isPrivateAddress(ip) || isOwnPublicAddress(ip);
}

/** The DNS judge for a public fetch, at lookup and at connect. Pure. */
export function judgePublicAnswers(
  host: string,
  answers: ReadonlyArray<{ address: string }>,
): string | null {
  if (answers.length === 0) return `${host} does not resolve to any address.`;
  if (answers.some((a) => isPrivateAddress(a.address))) {
    return `${host} points into a private network, so Loki will not connect to it.`;
  }
  if (!isFleetSiteHost(host) && answers.some((a) => isOwnPublicAddress(a.address))) {
    return `${host} points at Loki's own server, so Loki will not connect to it.`;
  }
  return null;
}

export type PublicUrlVerdict = { ok: true; url: URL } | { ok: false; reason: string };

function effectivePort(url: URL): number {
  if (url.port) return Number(url.port);
  return url.protocol === "https:" ? 443 : 80;
}

const bare = (url: URL) => url.hostname.replace(/^\[|\]$/g, "");

/** What a URL says about itself, before any network. Pure. */
export function checkPublicUrl(input: string | URL): PublicUrlVerdict {
  let url: URL;
  try {
    url = new URL(typeof input === "string" ? input : input.toString());
  } catch {
    return { ok: false, reason: "Not a valid URL." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "Only http and https addresses can be checked." };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "Leave the username and password out of the URL." };
  }
  if (!ALLOWED_PORTS.has(effectivePort(url))) {
    return {
      ok: false,
      reason: "Only addresses on the usual web ports (80 and 443) can be checked.",
    };
  }
  const host = bare(url);
  if (!host || LOCAL_NAME.test(host)) {
    return { ok: false, reason: "That address only works on a private network." };
  }
  if (looksLikeIp(host) && isRefusedAddress(host)) {
    return { ok: false, reason: "That address is private, so Loki will not fetch it." };
  }
  return { ok: true, url };
}

export interface PublicFetchDeps {
  /** DNS lookup (default: node:dns). */
  lookup?: LookupLike;
  /** The transport, called with redirect "manual" (default: publicTransport). */
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  /** Hand a 3xx back instead of following it (a link check). Default false. */
  returnRedirects?: boolean;
}

/** checkPublicUrl plus the DNS answer, before anything is fetched. */
export async function vetPublicUrl(
  input: string | URL,
  deps: Pick<PublicFetchDeps, "lookup"> = {},
): Promise<PublicUrlVerdict> {
  const verdict = checkPublicUrl(input);
  if (!verdict.ok) return verdict;
  const host = bare(verdict.url);
  if (!looksLikeIp(host)) {
    try {
      await assertPublicHost(host, deps.lookup, judgePublicAnswers);
    } catch (error) {
      return { ok: false, reason: (error as Error).message };
    }
  }
  return verdict;
}

/**
 * The transport: undici through the guarded dialer with the public judge, so
 * the connection itself refuses a private or box answer (DNS rebinding).
 * Redirects are the caller's to follow. Exported for site-consult, which
 * keeps its own hop loop and its own sentences.
 */
export async function publicTransport(url: string, init: RequestInit): Promise<Response> {
  const { fetch: undiciFetch } = await import("undici");
  const res = await undiciFetch(url, {
    ...(init as import("undici").RequestInit),
    redirect: "manual",
    dispatcher: await guardedDispatcher(judgePublicAnswers),
  });
  return res as unknown as Response;
}

export class PublicFetchRefused extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "PublicFetchRefused";
  }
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
  const doFetch = deps.fetchImpl ?? publicTransport;
  let current = input;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const verdict = await vetPublicUrl(current, deps);
    if (!verdict.ok) throw new PublicFetchRefused(verdict.reason);
    const response = await doFetch(verdict.url.toString(), { ...init, redirect: "manual" });
    const location = response.headers.get("location");
    if (!deps.returnRedirects && response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => {});
      current = new URL(location, verdict.url).toString();
      continue;
    }
    return { response, url: verdict.url.toString() };
  }
  throw new PublicFetchRefused("Too many redirects.");
}
