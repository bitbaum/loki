/**
 * Which page origins may use a widget token — the one rule every widget route
 * applies (boot, ingest, chat, advise, transcribe).
 *
 * A token's `origins` list is written when the widget is installed. A site's
 * addresses, though, live in apps.conf (the hosting SSOT), and can grow
 * afterwards: a short preview host added beside the long one, a customer
 * domain attached by hand. Before this, any address added outside Loki's own
 * attach flow was missing from the token, so the widget silently refused to
 * render there while working on the site's other address — the
 * "why is the widget on one URL and not the other?" report (xhiva, 2026-10-08:
 * xhiva.orangecat.ch was in apps.conf, not in the token).
 *
 * So an origin is allowed when the token lists it, OR when it is another
 * address of a hosted site the token already lists, OR when it is one of the
 * token's project's registered domains (a site moved to its own domain, such
 * as heidi.orangecat.ch to fragheidi.ch, src/lib/project-domains.ts). The
 * token names the site; the register says where that site lives. No address
 * is ever allowed that is not the token's own site.
 */
import type { HostedApp } from "@/lib/register/apps-conf";
import { expandDomains, hostedApps, projectDomains } from "@/lib/project-domains";

/**
 * The token's origins plus every other address of the hosted site(s) they
 * belong to, and the project's registered domains (src/lib/project-domains.ts:
 * its live URL and its own domain, such as fragheidi.ch), as
 * `https://<domain>` origins. Only https origins are ever added; localhost and
 * IP literals never are. Pure, for tests: pass the apps and the domains.
 */
export function expandWidgetOrigins(
  tokenOrigins: readonly string[],
  apps: readonly HostedApp[],
  registeredDomains: Iterable<string> = [],
): Set<string> {
  const allowed = new Set(tokenOrigins);
  for (const domain of expandDomains([...tokenOrigins, ...registeredDomains], apps)) {
    allowed.add(`https://${domain}`);
  }
  return allowed;
}

export type OriginCheck = {
  /** The token's allowlist; empty or null means "any origin". */
  tokenOrigins: readonly string[] | null | undefined;
  /** The request's Origin header. */
  origin: string | null;
  /**
   * Whether a request without an Origin header passes. Boot allows it (same-
   * origin dogfood, curl health checks); the routes that accept input do not.
   */
  allowMissingOrigin: boolean;
  /**
   * The token's project, whose registered domains are allowed too. Read only
   * when the origin is not already on the token or its hosted site.
   */
  project?: { userId: string; projectId: string } | null;
};

export type OriginSources = {
  apps?: readonly HostedApp[];
  projectDomains?: (userId: string, projectId: string) => Promise<Iterable<string>>;
};

/** Is this request's origin allowed to use the token? */
export async function isWidgetOriginAllowed(
  { tokenOrigins, origin, allowMissingOrigin, project }: OriginCheck,
  sources: OriginSources = {},
): Promise<boolean> {
  if (!tokenOrigins?.length) return true;
  if (!origin) return allowMissingOrigin;
  if (tokenOrigins.includes(origin)) return true;
  const apps = sources.apps ?? hostedApps();
  if (expandWidgetOrigins(tokenOrigins, apps).has(origin)) return true;
  if (!project) return false;
  const load = sources.projectDomains ?? projectDomains;
  const registered = await load(project.userId, project.projectId).catch(() => []);
  return expandWidgetOrigins(tokenOrigins, apps, registered).has(origin);
}
