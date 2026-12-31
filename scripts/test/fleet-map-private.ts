/**
 * Nothing an owner keeps to themselves reaches a public fleet surface.
 *
 * On 2026-12-26 the signed-out /api/fleet/map carried eleven projects nobody
 * had listed, each with its stored brief (one named a private person's case),
 * its goals, and dev-log lines with server paths, ports and secrets' names.
 *
 * This runs the real loaders, routes and pages on two projects full of such
 * text, one listed and one not. Only the database, the network and the page
 * chrome are stubbed. The operator's own map is checked to still hold the
 * notes, so an empty answer cannot pass for a clean one.
 *
 * Run: npx tsx scripts/test/fleet-map-private.ts
 */
import assert from "node:assert/strict";
import type Module from "node:module";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FLEET_SITE_COPY } from "@/config/fleet-site-copy";
import { attributes } from "@/db/schema/attributes";
import { goals } from "@/db/schema/goals";
import * as appsConf from "@/lib/register/apps-conf";
import * as repoRecords from "@/lib/register/repo-records";

const BRIEF = "PRIVATE-BRIEF: the housing case of Jane Placeholder";
const GOAL = "PRIVATE-GOAL: win the first case";
const LOG =
  "PRIVATE-LOG: read /opt/hidden/.env and /etc/postgresql/16/main, restarted 127.0.0.1:4012, set CRON_SECRET and STRIPE_SECRET_KEY";
const NEXT = "PRIVATE-NEXT: rotate STRIPE_SECRET_KEY in /opt/hidden/.env";
/** Parts of the text above, and the unlisted project's own name and host. */
const SECRETS =
  /PRIVATE-|Jane|housing|\/opt\/|\/etc\/|\.env\b|127\.0\.0\.1|4012|CRON_SECRET|STRIPE_SECRET_KEY|hidden-case|orphan/i;

const project = (id: string, slug: string, listedPublicly: boolean) => ({
  id,
  name: slug,
  slug,
  title: null,
  description: BRIEF,
  gitUrl: `https://github.com/bitbaum/${slug}.git`,
  liveUrl: listedPublicly ? null : "http://127.0.0.1:4012",
  hostedApp: null,
  orangecatProjectId: null,
  solonOrgSlug: null,
  isActive: true,
  listedPublicly,
  clientWork: null,
  portfolioConsentAt: null,
  entityProjectId: `e-${id}`,
  stack: "Next.js. Reads CRON_SECRET from /opt/hidden/.env.",
  devLog: [{ date: "2026-12-25T00:00:00.000Z", done: LOG, next: NEXT, todos: LOG }],
});
// "heidi" has reviewed copy; "plain" is listed with none; "hidden-case" is not listed.
const owned = [
  project("1", "heidi", true),
  project("2", "plain", true),
  project("3", "hidden-case", false),
];

const rowsOf = new Map<unknown, unknown[]>([
  [
    attributes,
    owned.map((p) => ({
      entityId: p.entityProjectId,
      key: "problem",
      value: "Dialect is hard. Needs STRIPE_SECRET_KEY.",
    })),
  ],
  [goals, owned.map((p) => ({ entityId: p.entityProjectId, title: GOAL, status: "active" }))],
]);
/** Any drizzle chain, answering with the rows of the table it reads. */
function query(rows: unknown[] = []): unknown {
  return new Proxy(() => {}, {
    get: (_t, key) =>
      key === "then"
        ? (done: (r: unknown[]) => unknown) => Promise.resolve(rows).then(done)
        : (...args: unknown[]) => query(key === "from" ? (rowsOf.get(args[0]) ?? []) : rows),
  });
}

function stub(path: string, exports: Record<string, unknown>) {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, paths: [], exports } as unknown as Module;
}
const apps = appsConf.parseAppsConf(`
heidi|4025|heidi.orangecat.ch|/r/heidi|.|-|bitbaum|product|live|-|-|2026-09-10
hidden-case|4012|hidden-case.orangecat.ch|/opt/hidden|.|-|bitbaum|product|live|-|-|2026-09-10
orphan|4013|orphan.orangecat.ch|/opt/orphan|.|-|bitbaum|product|live|-|-|2026-09-10
`);
stub("../../src/db", { db: query() });
stub("../../src/db/queries/user-projects", {
  getUserProjects: async () => owned,
  getPubliclyListedProjects: async () => owned.filter((p) => p.listedPublicly),
});
stub("../../src/db/queries/frontier", {
  getSelfImprovementTarget: async () => ({ userId: "owner" }),
});
stub("../../src/lib/session", {
  getSessionUserId: async () => null,
  getApiUserId: async () => null,
});
stub("../../src/lib/register/apps-conf", {
  ...appsConf,
  readAppsConf: () => apps,
});
stub("../../src/lib/register/solon", {
  solonClaims: async () => ({ checked: true, claims: new Map() }),
});
stub("../../src/lib/register/orangecat", {
  keepVerifiedOrangecatLinks: async () => {},
  orangecatProjectsThatResolve: async () => ({ live: new Set() }),
});
stub("../../src/lib/register/repo-records", {
  ...repoRecords,
  loadRepoRecords: async () =>
    repoRecords.recordsFromFiles("bitbaum/x", {
      readme: `# X\n\nA README opening that no one reviewed as public copy. ${BRIEF}.\n`,
      roadmap:
        "## Now\n\n### Listen first\n\n- [x] Hear it\n- [ ] Move /opt/hidden/.env\n\n### Set CRON_SECRET\n",
      changelog: "## 2026-12-24\n\n- Slower audio. Now on 127.0.0.1:4012.\n- Set CRON_SECRET\n",
    }),
});
type Shell = Record<"title" | "lede" | "facts" | "actions" | "children", ReactNode>;
stub("../../src/components/public/PublicPage", {
  PublicPage: (p: Shell) =>
    createElement(Fragment, null, p.title, p.lede, p.facts, p.actions, p.children),
});
stub("../../src/components/public/FinalCta", { FinalCta: () => null });
stub("../../src/components/public/FleetSortMenu", { FleetSortMenu: () => null });

/** Every key at every level, so a new field has to be added here on purpose. */
function shape(value: unknown, at = "", out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => shape(v, `${at}[]`, out));
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) {
      out.add(`${at}.${k}`);
      shape(v, `${at}.${k}`, out);
    }
  return out;
}

async function main() {
  const { loadFleetMap, loadFleetMapFor } = await import("../../src/lib/register/load-map");
  const { publicFleetMap } = await import("../../src/lib/register/public-map");

  const operator = (await loadFleetMap("operator"))!;
  assert.deepEqual(operator.projects.map((p) => p.slug).sort(), [
    "heidi",
    "hidden-case",
    "orphan",
    "plain",
  ]);
  assert.match(JSON.stringify(operator), /PRIVATE-LOG.*127\.0\.0\.1:4012.*CRON_SECRET/);
  assert.match(JSON.stringify(operator), /PRIVATE-NEXT/);
  console.log("  ✓ the operator's own map still has every project and its notes");

  const { GET: getMap } = await import("../../src/app/api/fleet/map/route");
  const res = await getMap();
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.equal(text.match(SECRETS)?.[0], undefined, "/api/fleet/map");
  const map = JSON.parse(text) as typeof operator;
  assert.deepEqual(map.projects.map((p) => p.slug).sort(), ["heidi", "plain"]);
  assert.equal(map.summary.projects, 2, "the count does not give an unlisted project away");
  const heidi = map.projects.find((p) => p.slug === "heidi")!;
  const plain = map.projects.find((p) => p.slug === "plain")!;
  assert.equal(heidi.what, FLEET_SITE_COPY.heidi.blurb);
  assert.equal(plain.what, null, "no reviewed copy, no description: not the README, not the brief");
  assert.equal(heidi.next, null);
  assert.equal(heidi.now.lastLog, null);
  assert.deepEqual(
    heidi.roadmap.map((r) => [r.title, r.milestones.map((m) => m.title)]),
    [["Listen first", ["Hear it", "Internal step"]]],
  );
  // What leaves Loki carries a step's id beside the text (mapForOtherSites):
  // an entry's `refs`, one list for each line of `done`, here citing nothing.
  assert.deepEqual(heidi.changelog, [{ date: "2026-12-24", done: "Slower audio.", refs: [[]] }]);
  assert.deepEqual(
    (heidi.roadmap as Array<{ id?: unknown }>).map((r) => r.id),
    [null],
    "a roadmap item's id is beside its title, null when it has none",
  );
  assert.equal(heidi.identity.problem, "Dialect is hard.");
  console.log("  ✓ /api/fleet/map: listed projects only, no brief, goal, log or server detail");

  const mine = (await loadFleetMapFor("owner"))!;
  assert.equal(mine.projects.length, operator.projects.length);
  const theirs = JSON.stringify(await loadFleetMapFor("someone-else"));
  assert.match(theirs, /heidi/);
  assert.equal(theirs.match(SECRETS)?.[0], undefined, "another person's chat");
  console.log("  ✓ Loki's chat: the owner's whole list for the owner, the public one for others");

  // A column that turns up on the operator's map tomorrow stays there.
  const grown = structuredClone(operator) as unknown as Record<string, unknown> & {
    projects: Record<string, Record<string, unknown>>[];
  };
  grown.extra = BRIEF;
  for (const p of grown.projects) {
    (p as Record<string, unknown>).extra = BRIEF;
    for (const key of ["urls", "identity", "now", "records"]) p[key].extra = BRIEF;
  }
  const kept = publicFleetMap(grown as unknown as typeof operator);
  assert.deepEqual(shape(kept), shape(publicFleetMap(operator)));
  assert.doesNotMatch(JSON.stringify(kept), /PRIVATE-|"extra"/);
  assert.deepEqual(Object.keys(kept.projects[0]).sort(), [
    "changelog",
    "client",
    "identity",
    "layer",
    "name",
    "next",
    "now",
    "owner",
    "records",
    "roadmap",
    "since",
    "slug",
    "stack",
    "status",
    "urls",
    "what",
  ]);
  console.log("  ✓ the serializer emits named fields only");

  const { GET: getRegister } = await import("../../src/app/api/fleet/register/route");
  const { NextRequest } = await import("next/server");
  const register = await (
    await getRegister(new NextRequest("https://loki.example/api/fleet/register"))
  ).text();
  assert.match(register, /"slug":"heidi"/);
  assert.equal(register.match(SECRETS)?.[0], undefined, "/api/fleet/register");
  console.log("  ✓ the signed-out register has none of it");

  const { default: FleetPage } = await import("../../src/app/fleet/page");
  const { default: ProfilePage } = await import("../../src/app/fleet/[slug]/page");
  const list = renderToStaticMarkup(await FleetPage({ searchParams: Promise.resolve({}) }));
  assert.match(list, /id="heidi"/);
  assert.match(list, /id="plain"/);
  assert.equal(list.match(SECRETS)?.[0], undefined, "/fleet");
  for (const slug of ["heidi", "plain"]) {
    const html = renderToStaticMarkup(await ProfilePage({ params: Promise.resolve({ slug }) }));
    assert.match(html, /Listen first/);
    assert.equal(html.match(SECRETS)?.[0], undefined, `/fleet/${slug}`);
  }
  await assert.rejects(
    async () => ProfilePage({ params: Promise.resolve({ slug: "hidden-case" }) }),
    /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/,
    "an unlisted project's page is a 404",
  );
  console.log("  ✓ /fleet and /fleet/<slug> have none of it; the unlisted project is a 404");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
