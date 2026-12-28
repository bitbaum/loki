import type { ProductSource } from "@bitbaum/adminkit/products";
import { FLEET_SITES } from "@/config/fleet-sites";

/**
 * The owner's products, for Business › All products. The LIST is the
 * register's (fleet-sites.ts, derived from apps.conf), so a new live site is on
 * the page without anybody adding it, plus UNLISTED: OrangeCat, which is not in
 * the register, and a product that is there but not yet on the public site list
 * (status `prospect`). This page is private, so it shows those too.
 * Here is only what the register does not say: where its back office is, and
 * its own domain where the fleet address only redirects (a token is never sent
 * through a redirect).
 *
 * A product answers GET /api/admin/metrics to the token
 * ADMIN_METRICS_TOKEN_<KEY>, one per product, which app-secrets.sh puts in both
 * env files ("ensure loki"). Until it has one, its row says "not connected".
 */
const KNOWN: Readonly<Record<string, { office?: string; url?: string }>> = {
  biaslens: { office: "/manage" },
  evig: { office: "/admin" },
  heidi: { office: "/manage", url: "https://fragheidi.ch" },
  orangecat: { office: "/manage" },
  skif: { office: "/manage" },
  solon: { office: "/manage" },
  substrata: { office: "/manage" },
  tlonix: { office: "/manage", url: "https://tlonix.com" },
};

export const UNLISTED = [
  { name: "OrangeCat", url: "https://orangecat.ch" },
  { name: "Skif", url: "https://skif.orangecat.ch" },
];

const SITES = [...UNLISTED, ...FLEET_SITES];

/** `https://surf-your-life.orangecat.ch` is `surf-your-life`. */
const keyOf = (url: string) => new URL(url).hostname.split(".")[0]!;

export const metricsTokenName = (key: string) =>
  `ADMIN_METRICS_TOKEN_${key.toUpperCase().replaceAll("-", "_")}`;

export function ownProducts(env: Record<string, string | undefined>): ProductSource[] {
  return SITES.map(({ name, url }) => {
    const id = keyOf(url);
    const known = KNOWN[id];
    return {
      id,
      name,
      url: known?.url ?? url,
      office: known?.office,
      token: env[metricsTokenName(id)],
    };
  });
}
