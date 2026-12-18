/**
 * A project's registered domains: the one answer to "is this address one of
 * our projects' own?".
 *
 * Products are moving off orangecat.ch to their own domains (DLE-65): Heidi
 * already answers https://heidi.orangecat.ch with a redirect to
 * https://fragheidi.ch. The rule (G, 2026-12) is that a project's own domain
 * is accepted everywhere its orangecat.ch address is. Four guards each had
 * their own idea of "ours" (a hardcoded suffix, apps.conf alone, the token's
 * install-time list), so the moved domain was refused by each in turn. They
 * all ask this module now:
 *
 * - the widget's origin check (src/lib/widget/origin.ts),
 * - the owner's return link (src/lib/feedback/owner-pass.ts),
 * - the OrangeCat build handoff's public URL
 *   (src/lib/integrations/orangecat-build-intent.ts),
 * - the Cat's Telegram reply button (src/lib/telegram/cat-bridge.ts).
 *
 * The source is what is registered, never a list in code:
 * - the project's live URL (user_projects.live_url), which attaching an own
 *   domain writes (site-domain-attach.ts) and the Atlas site PATCH edits,
 * - its custom domain (the production_url attribute, written beside it),
 * - every other address of the hosted app (apps.conf, the hosting register)
 *   that shares one of those hosts, so the free orangecat.ch address and the
 *   own domain belong to one project.
 *
 * Whatever a row says, an address is never "ours" over http:, on a
 * non-default port, with credentials in it, or on localhost or an IP literal.
 */
import { readAppsConf, type HostedApp } from "@/lib/register/apps-conf";
import { studioRepoRoot } from "@/lib/site-cd-local";
import { PROJECT_ATTR } from "@/config/project-attrs";

/** apps.conf ships with the build and changes with deploys; re-read it at most this often. */
const APPS_TTL_MS = 5 * 60 * 1000;
let cachedApps: { apps: HostedApp[]; at: number } | null = null;

/** Every hosted app: the box's working register first, then the one in this build. */
export function hostedApps(): HostedApp[] {
  if (cachedApps && Date.now() - cachedApps.at < APPS_TTL_MS) return cachedApps.apps;
  // The box's working register first: a domain added there lands before main deploys.
  const apps = [...readAppsConf(studioRepoRoot()), ...readAppsConf()];
  cachedApps = { apps, at: Date.now() };
  return apps;
}

/**
 * A host that is never a registered domain, whatever a register row says:
 * localhost (and *.localhost), an IPv4 or IPv6 literal, a single label.
 */
export function isRefusedHost(raw: string): boolean {
  const host = raw.trim().toLowerCase().replace(/\.$/, "");
  if (!host || !host.includes(".")) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.includes(":") || host.startsWith("[")) return true;
  // WHATWG URL turns every IPv4 spelling (0x7f.1, 2130706433) into dotted
  // decimal; a numeric last label is an IP to it either way.
  if (/^\d+$/.test(host.split(".").pop() ?? "")) return true;
  return false;
}

/**
 * The domain a registered URL (or a bare host) names, lowercased, or null
 * when it cannot be a project's own domain: not http(s), a port, credentials,
 * localhost or an IP.
 */
export function registeredHost(raw: string | null | undefined): string | null {
  const text = raw?.trim();
  if (!text || text === "-") return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.port || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  return isRefusedHost(host) ? null : host;
}

/**
 * The seeds' domains plus every address of each hosted app that shares one
 * with them. One hop: an app is joined by a seed, never by another app's
 * address. Pure, for tests: pass the apps.
 */
export function expandDomains(
  seeds: Iterable<string | null | undefined>,
  apps: readonly HostedApp[],
): Set<string> {
  const seedHosts = new Set<string>();
  for (const seed of seeds) {
    const host = registeredHost(seed);
    if (host) seedHosts.add(host);
  }
  const domains = new Set(seedHosts);
  for (const app of apps) {
    if (!app.domains.some((d) => seedHosts.has(d.toLowerCase()))) continue;
    for (const d of app.domains) {
      const host = registeredHost(d);
      if (host) domains.add(host);
    }
  }
  return domains;
}

/**
 * `raw` as a URL when it is an https page on one of `domains`, else null.
 * Exact host match: a registered fragheidi.ch does not open
 * fragheidi.ch.evil.io or evil.fragheidi.ch. http:, a port, credentials,
 * localhost and IP literals are refused even when listed.
 */
export function urlOnDomains(raw: string, domains: Iterable<string>): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (isRefusedHost(host)) return null;
  for (const d of domains) if (d.toLowerCase() === host) return url;
  return null;
}

/** What a project has registered as its address: its live URL and its custom domain. */
export type ProjectRegistration = {
  liveUrl: string | null | undefined;
  productionUrl: string | null | undefined;
};

/** A project's registered domains, from its registration and the hosting register. Pure. */
export function projectDomainsFrom(
  registration: ProjectRegistration,
  apps: readonly HostedApp[],
): Set<string> {
  return expandDomains([registration.liveUrl, registration.productionUrl], apps);
}

const PROJECT_TTL_MS = 60 * 1000;
const projectCache = new Map<string, { domains: Set<string>; at: number }>();

/**
 * One project's registered domains (see the header). Cached for a minute per
 * project: the widget routes ask on every request that misses the token's
 * own list. A failed read is an empty set: nothing extra is allowed.
 */
export async function projectDomains(userId: string, projectId: string): Promise<Set<string>> {
  const key = `${userId}:${projectId}`;
  const hit = projectCache.get(key);
  if (hit && Date.now() - hit.at < PROJECT_TTL_MS) return hit.domains;
  let domains = new Set<string>();
  try {
    const [{ getUserProjectByEntityId }, { fetchAttributesByEntityIds }] = await Promise.all([
      import("@/db/queries/user-projects"),
      import("@/db/queries/utils"),
    ]);
    const [project, attrs] = await Promise.all([
      getUserProjectByEntityId(userId, projectId),
      fetchAttributesByEntityIds([projectId]),
    ]);
    domains = projectDomainsFrom(
      {
        liveUrl: project?.liveUrl,
        productionUrl: attrs.get(projectId)?.[PROJECT_ATTR.PRODUCTION_URL],
      },
      hostedApps(),
    );
  } catch (e) {
    console.warn(`[project-domains] ${projectId}: ${e instanceof Error ? e.message : e}`);
    return domains;
  }
  if (projectCache.size > 1000) projectCache.clear();
  projectCache.set(key, { domains, at: Date.now() });
  return domains;
}

/** Every registered project's domains: all live URLs and all hosted addresses. Pure. */
export function fleetDomainsFrom(
  liveUrls: readonly string[],
  apps: readonly HostedApp[],
): Set<string> {
  const domains = new Set<string>();
  for (const url of liveUrls) {
    const host = registeredHost(url);
    if (host) domains.add(host);
  }
  for (const app of apps) {
    for (const d of app.domains) {
      const host = registeredHost(d);
      if (host) domains.add(host);
    }
  }
  return domains;
}

const FLEET_TTL_MS = 5 * 60 * 1000;
let fleetCache: { domains: Set<string>; at: number } | null = null;

/**
 * Every registered project domain, for the routes that are not about one
 * project (the OrangeCat handoff, the Cat's reply). Cached five minutes. A
 * failed read keeps the last answer, or is empty: nothing extra is allowed.
 */
export async function registeredProjectDomains(): Promise<Set<string>> {
  if (fleetCache && Date.now() - fleetCache.at < FLEET_TTL_MS) return fleetCache.domains;
  try {
    const { listRegisteredLiveUrls } = await import("@/db/queries/user-projects");
    const domains = fleetDomainsFrom(await listRegisteredLiveUrls(), hostedApps());
    fleetCache = { domains, at: Date.now() };
    return domains;
  } catch (e) {
    console.warn(`[project-domains] fleet: ${e instanceof Error ? e.message : e}`);
    return fleetCache?.domains ?? new Set();
  }
}
