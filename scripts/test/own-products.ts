/** Business › All products: the list is the register's, and a token goes only where it belongs. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FLEET_SITES } from "../../src/config/fleet-sites";
import { metricsTokenName, ownProducts, UNLISTED } from "../../src/config/own-products";

const products = ownProducts({ ADMIN_METRICS_TOKEN_HEIDI: "h", ADMIN_METRICS_TOKEN: "loki's own" });
assert.equal(
  products.length,
  FLEET_SITES.length + UNLISTED.length,
  "every live site, and those not listed",
);
assert.equal(
  new Set(products.map((p) => p.id)).size,
  products.length,
  "no key twice: listed now? Drop it from UNLISTED",
);
assert.ok(products.every((p) => p.url.startsWith("https://")));

const heidi = products.find((p) => p.id === "heidi")!;
assert.equal(heidi.token, "h");
assert.equal(heidi.url, "https://fragheidi.ch", "its own domain: the fleet address redirects");
assert.deepEqual(
  products.filter((p) => p.token).map((p) => p.id),
  ["heidi"],
  "Loki's own token is sent to nobody",
);
assert.equal(metricsTokenName("surf-your-life"), "ADMIN_METRICS_TOKEN_SURF_YOUR_LIFE");

// Every pair the box writes for Loki is one this page reads.
const registry = readFileSync("scripts/hetzner/app-secrets.sh", "utf8");
const written = [...registry.matchAll(/^loki\|(ADMIN_METRICS_TOKEN_\w+)\|pair:/gm)].map(
  (m) => m[1]!,
);
assert.ok(written.length > 0);
const read = new Set(products.map((p) => metricsTokenName(p.id)));
for (const name of written) assert.ok(read.has(name), `${name} is read by no product`);
console.log("own-products: ok");
