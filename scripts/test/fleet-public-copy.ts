/**
 * The public fleet pages print only public copy.
 *
 * On 2026-12-26 Diplodoctor's card and page read "created_date: …
 * last_modified_summary: DIPLODOCTOR_MODEL may only …", BiasLens's card was a
 * note about its own repository name, Camille's card said nothing, and
 * /fleet/diplodoctor called a live project "not released".
 *
 * This renders the real page components, /fleet and /fleet/[slug], on register
 * rows and repository files shaped like the ones that caused it. Only their
 * I/O (session, database, network) and the site chrome are stubbed.
 *
 * Run: npx tsx scripts/test/fleet-public-copy.ts
 */
import assert from "node:assert/strict";
import type Module from "node:module";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FLEET_SITE_COPY } from "@/config/fleet-site-copy";
import type { RegisterRow } from "@/lib/register/build";
import { buildFleetMap, type MapProfile } from "@/lib/register/map";
import { publicText } from "@/lib/register/public-copy";
import { publicFleetMap } from "@/lib/register/public-map";
import { withProjectWhat } from "@/lib/register/public-register";
import { recordsFromFiles } from "@/lib/register/repo-records";

const FORBIDDEN: [string, RegExp][] = [
  ["a metadata key", /created_date|last_modified/i],
  ["an env-style name", /\b[A-Z][A-Z0-9_]*_(?:MODEL|KEY|TOKEN)\b/],
];
function assertPublic(html: string, where: string) {
  for (const [what, pattern] of FORBIDDEN) {
    assert.equal(html.match(pattern)?.[0], undefined, `${where} renders ${what}`);
  }
}

const row = (slug: string, status: string | null, description: string | null): RegisterRow => ({
  slug,
  name: slug,
  description,
  repo: slug,
  site: status
    ? {
        url: `https://${slug}.example.ch`,
        host: `${slug}.example.ch`,
        kind: status === "demo" ? "demo" : "product",
        status,
        owner: "bitbaum",
        since: "2026-09-10",
      }
    : null,
  loki: { id: `p-${slug}`, liveUrl: null },
  orangecat: null,
  solon: null,
  client: { work: false, consentedAt: null },
});

const HEADER =
  "created_date: 2026-09-10\nlast_modified_date: 2026-12-23\nlast_modified_summary: DIPLODOCTOR_MODEL may only start the free chain at a free-chain id.\n";

const rows = [
  row("diplodoctor", "live", null),
  row("biaslens", "validating", "Canonical product repository: bitbaum/biaslens."),
  row("camille-boulangerie", "demo", null),
  // No reviewed copy: the stored description must not stand in for it.
  row("dirty-stored", "live", `${HEADER}Set GROQ_API_KEY first. A tool for bakers.`),
  row("nothing-written", "live", null),
];

const profiles = new Map<string, MapProfile>([
  [
    "diplodoctor",
    {
      stack: "Next.js. Reads DIPLODOCTOR_MODEL at start.",
      identity: { problem: "Reports are hard to read. Needs OPENAI_API_KEY.", mission: "A_TOKEN" },
      repo: recordsFromFiles("bitbaum/diplodoctor", {
        readme: `# Diplodoctor\n\n${HEADER}\nOne health platform. Your own health file, kept on your device.\n`,
        roadmap:
          "## Now\n\n### Read a report\n\n- [x] Paste a report\n- [ ] Rotate GROQ_API_KEY\n\n### Move BOX_TOKEN\n",
        changelog:
          "## 2026-12-23\n\n- Lab values follow each other. DIPLODOCTOR_MODEL is checked.\n- Rotated OPENAI_API_KEY\n\n## 2026-12-22\n\n- last_modified_summary: header added\n",
      }),
    },
  ],
]);

const cards = withProjectWhat(
  rows,
  new Map(rows.map((r) => [r.loki!.id, profiles.get(r.slug)?.repo ?? null])),
);
const map = publicFleetMap(buildFleetMap(rows, profiles, new Map()));

// ── The pages, with their I/O replaced ─────────────────────────────────────
function stub(path: string, exports: Record<string, unknown>) {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, paths: [], exports } as unknown as Module;
}
type Shell = Record<"title" | "lede" | "facts" | "actions" | "children", ReactNode>;
stub("../../src/components/public/PublicPage", {
  PublicPage: (p: Shell) =>
    createElement(Fragment, null, p.title, p.lede, p.facts, p.actions, p.children),
});
stub("../../src/components/public/FinalCta", { FinalCta: () => null });
stub("../../src/components/public/FleetSortMenu", { FleetSortMenu: () => null });
stub("../../src/lib/session", { getSessionUserId: async () => null });
stub("../../src/db/queries/frontier", { getSelfImprovementTarget: async () => null });
stub("../../src/lib/register/load-fleet-page", {
  loadFleetPage: async () => ({
    apps: [],
    solon: { checked: true, claims: new Map() },
    rows: cards,
    orangecatLive: new Set(),
    titleOf: (r: RegisterRow) => r.name,
  }),
});
stub("../../src/lib/register/load-map", {
  loadFleetMap: async () => map,
  publiclyListedSlugs: async () => new Set(rows.map((r) => r.slug)),
});

async function main() {
  const { default: FleetPage } = await import("../../src/app/fleet/page");
  const { default: ProfilePage } = await import("../../src/app/fleet/[slug]/page");

  const list = renderToStaticMarkup(await FleetPage({ searchParams: Promise.resolve({}) }));
  const card = (slug: string) => {
    const html = new RegExp(`<li[^>]*id="${slug}".*?</li>`, "s").exec(list)?.[0];
    assert.ok(html, `${slug} has a card`);
    return html;
  };
  const page = async (slug: string) =>
    renderToStaticMarkup(await ProfilePage({ params: Promise.resolve({ slug }) }));

  assertPublic(list, "/fleet");
  for (const { slug, site } of rows) {
    const html = await page(slug);
    assertPublic(html, `/fleet/${slug}`);
    // One register row, one status word on both pages.
    assert.ok(card(slug).includes(site!.status), `${slug}: the card says ${site!.status}`);
    assert.ok(
      html.includes(`${site!.status} · ${site!.host}`),
      `${slug}: the page says ${site!.status}, as the card does`,
    );
    assert.doesNotMatch(html, /not released/);
  }
  console.log("  ✓ no card or profile renders metadata or env names; both print one status");

  const diplo = await page("diplodoctor");
  for (const slug of ["diplodoctor", "biaslens", "camille-boulangerie"]) {
    const { blurb } = FLEET_SITE_COPY[slug];
    assert.ok(card(slug).includes(blurb), `${slug}: its card shows its reviewed line`);
    assert.ok((await page(slug)).includes(blurb), `${slug}: so does its page`);
  }
  // Only the offending sentence goes, and the step count stays the record's.
  assert.match(diplo, /Reports are hard to read\./);
  assert.match(diplo, /Lab values follow each other\./);
  assert.match(diplo, /Paste a report/);
  assert.match(diplo, /1\/2 steps done/);
  assert.doesNotMatch(diplo, /Rotate|2026-12-22|One health platform/);
  console.log("  ✓ cards and pages show the reviewed line; the rest of the record is kept");

  for (const slug of ["dirty-stored", "nothing-written"])
    assert.doesNotMatch(card(slug), /ui-public-fleet-what|bakers/);
  console.log("  ✓ no reviewed line, no description block");

  assert.equal(publicText("Two lines.\nBoth kept."), "Two lines.\nBoth kept.");
  assert.equal(publicText("An AI chat for ERP users"), "An AI chat for ERP users");
  assert.equal(publicText("  "), null);
  for (const kept of [
    "Node.js/Next.js on Postgres",
    "/work/, /packages/ and every project page",
    "Follow https://loki.orangecat.ch/agent-setup/prompt.md.",
    "With investors and/or partners, 24/7",
  ])
    assert.equal(publicText(kept), kept);
  console.log("  ✓ ordinary text passes through unchanged");

  // As they stood in Heidi's changelog and Substrata's roadmap on 2026-12-26.
  for (const [text, kept] of [
    [
      "Account deletion cancels first. Prices only in env (HEIDI_PLUS_*).",
      "Account deletion cancels first. Prices only in env.",
    ],
    ["Heidi Max is here. Max prices HEIDI_MAX_* like Plus's.", "Heidi Max is here."],
    ["Set *_TOKEN and HEIDI_* first", null],
    [
      "The path is drawn (lessons/path-steps.tsx): a mark per lesson.",
      "The path is drawn: a mark per lesson.",
    ],
    ["It has a page (app/[locale]/(public)/page.tsx, from Natural Earth).", "It has a page."],
    [
      "One domain. The move is a box script (scripts/ops/move-to-substrata-ch.sh) plus a change to lib/site.ts.",
      "One domain.",
    ],
    ["lib/.../*.ts", null],
    ["Moved src/lib/money/ out", null],
    ["Two robot vacuums. docs/architecture/robots.md.", "Two robot vacuums."],
  ] as const)
    assert.equal(publicText(text), kept, text);
  console.log(
    "  ✓ repository files and setting families are dropped, the sentence around them kept",
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
