/**
 * A /fleet list card says what its /fleet/[slug] page says.
 *
 * QA, 2026-12-18: Diplodoctor's card on /fleet still read "built on the
 * existing Vita clinic portal… Vita is the credibility engine" while
 * /fleet/diplodoctor and /api/fleet/map showed the health-platform text. The
 * detail page and the map read the README's opening paragraph first
 * (projectWhat); the list card printed the stored description, typed once at
 * registration. The fix is at the source: the list's loader resolves every
 * row through the same function, so no card can disagree with its page.
 *
 * Run: npx tsx scripts/test/fleet-list-description.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildFleetMap, projectWhat } from "@/lib/register/map";
import { withProjectWhat } from "@/lib/register/public-register";
import { recordsFromFiles, type RepoRecords } from "@/lib/register/repo-records";
import type { RegisterRow } from "@/lib/register/build";

let pass = 0;
function check(name: string, fn: () => void) {
  fn();
  pass++;
  console.log(`  ✓ ${name}`);
}

const row = (slug: string, description: string | null, lokiId: string | null): RegisterRow => ({
  slug,
  name: slug,
  description,
  repo: slug,
  site: null,
  loki: lokiId ? { id: lokiId, liveUrl: null } : null,
  orangecat: null,
  solon: null,
  client: { work: false, consentedAt: null },
});

const VITA =
  "Cross-border medical tourism, built on the existing Vita clinic portal. Vita is the credibility engine.";
const diplodoctorReadme = recordsFromFiles("bitbaum/diplodoctor", {
  roadmap: null,
  changelog: null,
  readme:
    "# Diplodoctor\n\nOne health platform. Your own health file, kept on your device; a symptom\ncheck-in by voice or text with urgency and red-flag rules.\n",
});

const rows: RegisterRow[] = [
  row("diplodoctor", VITA, "p-diplo"),
  // A README with no usable lead: the stored description is the fallback.
  row("heidi", "Hiking companion for the Alps", "p-heidi"),
  // No repository records at all.
  row("causius", "Causal analysis for teams", "p-causius"),
  // A hosted site with no Loki project (owner view): nothing to resolve.
  row("orphan-site", null, null),
];
const repoByProjectId = new Map<string, RepoRecords | null>([
  ["p-diplo", diplodoctorReadme],
  [
    "p-heidi",
    recordsFromFiles("bitbaum/heidi", {
      roadmap: null,
      changelog: null,
      readme: "# Heidi\n\nBootstrapped with create-next-app.\n",
    }),
  ],
  ["p-causius", null],
]);

check("projectWhat: the README lead wins over the stored description", () => {
  assert.equal(projectWhat({ description: VITA }, diplodoctorReadme), diplodoctorReadme.lead);
  assert.match(diplodoctorReadme.lead ?? "", /^One health platform\./);
});

check("projectWhat: no lead, or no records, falls back to the stored description", () => {
  assert.equal(projectWhat({ description: "stored" }, { lead: null }), "stored");
  assert.equal(projectWhat({ description: "stored" }, null), "stored");
  assert.equal(projectWhat({ description: null }, undefined), null);
});

check("Diplodoctor's list card no longer carries the Vita pitch", () => {
  const listed = withProjectWhat(rows, repoByProjectId);
  const diplo = listed.find((r) => r.slug === "diplodoctor")!;
  assert.doesNotMatch(diplo.description ?? "", /Vita/);
  assert.match(diplo.description ?? "", /^One health platform\./);
});

check("every list card says exactly what its detail page (the map's `what`) says", () => {
  const listed = withProjectWhat(rows, repoByProjectId);
  const slugByProject = new Map(rows.map((r) => [r.loki?.id, r.slug]));
  const profiles = new Map(
    [...repoByProjectId].map(([id, repo]) => [slugByProject.get(id)!, { repo }]),
  );
  const map = buildFleetMap(rows, profiles, new Map());
  for (const card of listed) {
    const page = map.projects.find((p) => p.slug === card.slug);
    assert.ok(page, `${card.slug} is on the map`);
    assert.equal(card.description, page.what, `${card.slug}: card and page agree`);
  }
});

check("withProjectWhat does not mutate the rows it is given", () => {
  withProjectWhat(rows, repoByProjectId);
  assert.equal(rows[0].description, VITA);
});

check("the /fleet loader resolves descriptions through withProjectWhat", () => {
  const loader = readFileSync("src/lib/register/load-fleet-page.ts", "utf8");
  assert.match(loader, /withProjectWhat\(/);
  assert.match(loader, /loadRepoRecords\(/);
  const page = readFileSync("src/app/fleet/page.tsx", "utf8");
  assert.match(page, /await loadFleetPage\(/);
});

console.log(`\nfleet-list-description: ${pass} passed`);
