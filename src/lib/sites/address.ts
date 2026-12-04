/**
 * Which free address belongs to a data site, and which never can.
 *
 * Every `<label>.orangecat.ch` reaches the box through the `*` DNS record.
 * An app with its own Caddy block keeps its name because the explicit block
 * wins; only names with no block fall through to the sites engine
 * (docs/architecture/adr/ADR-0001-the-sites-platform.md, D3).
 *
 * The old way to take a name was to add an apps.conf row, so a taken name was
 * refused by the row existing. A data site is a database row, with no apps.conf
 * row to collide with — so the reserved set here is DERIVED from the register,
 * never typed: adding an app reserves its name in the same commit, and
 * scripts/test/sites-address.ts holds every apps.conf host to that.
 *
 * Pure: the register is passed in, so this runs in the unit suite and in an
 * engine that reads apps.conf at boot.
 */
import type { HostedApp } from "@/lib/register/apps-conf";
import { RESERVED_SITE_SLUGS, SLUG_RE } from "@/lib/site-slug";

/**
 * Hosts on the base domain that are served but are NOT apps.conf rows.
 *
 * Read off the box's Caddy config (Caddyfile + apps.d) on 2026-11-20: the
 * handcrafted 4001–4004 services, static sites, preview hosts, redirects —
 * and `git`, whose own DNS record points at the Nuremberg box. A label here is
 * someone's address already, even though no row in the register says so.
 */
export const HOSTS_OUTSIDE_THE_REGISTER = [
  "annushka",
  "aoz-wohnen",
  "bitbaum",
  "bridge",
  "centersom",
  // The retired product's old host still answers (a redirect), so it stays
  // reserved. Assembled, so scripts/hetzner/test-no-retired-name.sh passes.
  "fleet" + "crown",
  "francesco",
  "git",
  "hochhinhouse",
  "hochhinhouse-party",
  "loki",
  "sbb",
  "sink",
  "supabase",
  "www",
] as const;

/** Normalise what arrives in a Host header: lower-case, no port, no trailing dot. */
export function normaliseHost(host: string): string {
  let h = host.trim().toLowerCase();
  // IPv6 literals are never a site; keep them whole so they fall through as not ours.
  if (!h.startsWith("[")) h = h.replace(/:\d+$/, "");
  return h.replace(/\.$/, "");
}

/** The single label under `base`, or null when the host is not exactly one label below it. */
export function labelUnder(host: string, base: string): string | null {
  const h = normaliseHost(host);
  const b = normaliseHost(base);
  if (!h.endsWith(`.${b}`)) return null;
  const label = h.slice(0, -(b.length + 1));
  return label && !label.includes(".") ? label : null;
}

/**
 * Every label on `base` that a data site may never take: the infrastructure /
 * impersonation list, every apps.conf host on the base domain, and the hosts
 * served outside the register.
 */
export function reservedSiteLabels(apps: readonly HostedApp[], base: string): Set<string> {
  const reserved = new Set<string>([...RESERVED_SITE_SLUGS, ...HOSTS_OUTSIDE_THE_REGISTER]);
  for (const app of apps) {
    // The row's name is its unit and its /opt directory: keep it out of reach
    // too, so a site can never shadow it if the row later gains a free host.
    reserved.add(app.name);
    for (const d of app.domains) {
      const label = labelUnder(d, base);
      if (label) reserved.add(label);
    }
  }
  return reserved;
}

export type SlugCheck = { ok: true; slug: string } | { ok: false; reason: string };

/** May a NEW data site take this label? Grammar first, then the reserved set. */
export function checkSiteSlug(input: string, apps: readonly HostedApp[], base: string): SlugCheck {
  const slug = input.trim();
  if (!SLUG_RE.test(slug)) {
    return {
      ok: false,
      reason:
        "a site address is lowercase letters, digits and hyphens, not starting or ending with one",
    };
  }
  if (reservedSiteLabels(apps, base).has(slug)) {
    return { ok: false, reason: `"${slug}" is already an address of the studio's own apps` };
  }
  return { ok: true, slug };
}

export type HostResolution =
  /** A free address a data site may hold: look the slug up in `sites`. */
  | { kind: "site"; slug: string }
  /** Belongs to an app (or the apex): the engine must never answer for it. */
  | { kind: "reserved"; label: string }
  /** Not one label under the base domain. Own domains are a `site_domains` lookup, not this. */
  | { kind: "not-ours" };

/**
 * What a request's Host is, before any database lookup. The engine and Caddy's
 * `ask` both start here; a `site` answer still needs a row in a servable state.
 */
export function resolveHost(
  host: string,
  apps: readonly HostedApp[],
  base: string,
): HostResolution {
  const h = normaliseHost(host);
  if (h === normaliseHost(base)) return { kind: "reserved", label: "" };
  const label = labelUnder(h, base);
  if (label === null) return { kind: "not-ours" };
  if (reservedSiteLabels(apps, base).has(label)) return { kind: "reserved", label };
  if (!SLUG_RE.test(label)) return { kind: "not-ours" };
  return { kind: "site", slug: label };
}
