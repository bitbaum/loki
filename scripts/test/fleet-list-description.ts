/**
 * A /fleet list card says what its /fleet/[slug] page says, and both say only
 * the line reviewed for the public (FLEET_SITE_COPY).
 *
 * QA, 2026-12-18: Diplodoctor's card printed the stored description while its
 * page printed the README. 2026-12-26: falling back to the stored description
 * published an owner's private brief. One function decides it for every public
 * surface now, and it reads one reviewed file.
 *
 * Run: npx tsx scripts/test/fleet-list-description.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FLEET_SITE_COPY } from "@/config/fleet-site-copy";
import type { RegisterRow } from "@/lib/register/build";
import { buildFleetMap, projectWhat } from "@/lib/register/map";
import { publicFleetMap } from "@/lib/register/public-map";
import { withProjectWhat } from "@/lib/register/public-register";

let pass = 0;
function check(name: string, fn: () => void) {
  fn();
  pass++;
  console.log(`  ✓ ${name}`);
}

const STORED = "What the owner typed to brief an agent";
const row = (slug: string): RegisterRow => ({
  slug,
  name: slug,
  description: STORED,
  repo: slug,
  site: null,
  loki: { id: `p-${slug}`, liveUrl: null },
  orangecat: null,
  solon: null,
  client: { work: false, consentedAt: null },
});
const rows = [row("diplodoctor"), row("heidi"), row("no-reviewed-line")];

check("projectWhat is the reviewed line, or nothing", () => {
  assert.equal(projectWhat("diplodoctor"), FLEET_SITE_COPY.diplodoctor.blurb);
  assert.equal(projectWhat("no-reviewed-line"), null);
});

check("every card says exactly what its page and the public map say", () => {
  const map = publicFleetMap(buildFleetMap(rows, new Map(), new Map()));
  for (const card of withProjectWhat(rows)) {
    const page = map.projects.find((p) => p.slug === card.slug);
    assert.ok(page, `${card.slug} is on the map`);
    assert.equal(card.description, page.what, `${card.slug}: card and page agree`);
    assert.notEqual(card.description, STORED);
  }
});

check("withProjectWhat does not mutate the rows it is given", () => {
  withProjectWhat(rows);
  assert.equal(rows[0].description, STORED);
});

check("the /fleet loader resolves descriptions through withProjectWhat", () => {
  assert.match(readFileSync("src/lib/register/load-fleet-page.ts", "utf8"), /withProjectWhat\(/);
  assert.match(readFileSync("src/app/fleet/page.tsx", "utf8"), /await loadFleetPage\(/);
});

console.log(`\nfleet-list-description: ${pass} passed`);
