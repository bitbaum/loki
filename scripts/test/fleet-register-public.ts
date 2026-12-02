// /api/fleet/register used to hand anyone the studio owner's WHOLE register:
// 31 rows where /fleet shows the ones whose owner listed them, each with its
// free-text description (one was an internal brief naming a private person's
// case; one carried an owner's business text). This pins the fix:
//
//   signed out → /fleet's rows, /fleet's fields, no description, no hidden slug
//   owner / control bearer → the whole register, as before
//
// No database: the public path is built from the same pure functions as the
// route (fleetPageRows + publicRegisterRow + publicRegisterPayload), fed what
// getPubliclyListedProjects returns (listed projects only), and the route's
// wiring is held by reading its source, as public-catalogue-consent.ts does.
// Run: npx tsx scripts/test/fleet-register-public.ts
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { parseAppsConf } from "@/lib/register/apps-conf";
import { buildFleetRegister, type RegisterProjectInput } from "@/lib/register/build";
import { publicProfilePath } from "@/lib/register/map";
import {
  PUBLIC_ROW_FIELDS,
  PUBLIC_SITE_FIELDS,
  fleetPageRows,
  fullRegisterPayload,
  mayReadFullRegister,
  publicRegisterPayload,
  publicRegisterRow,
} from "@/lib/register/public-register";

let pass = 0;
let fail = 0;
function ok(cond: boolean, label: string) {
  if (cond) pass++;
  else {
    fail++;
    console.error(`✗ ${label}`);
  }
}

const HIDDEN = ["hendlar", "skif", "qa-agent-walk", "ivy-portal", "sites"];
const SECRET_TEXT = "INTERNAL-BRIEF-do-not-publish";

// The studio's box: hosted sites for hidden projects and for listed ones.
const apps = parseAppsConf(`
# name|port|domains|repo_path|app_dir|db|owner|kind|status|plan|price|since
hendlar|4101|hendlar.orangecat.ch|/x/hendlar|.|-|bitbaum|client-app|live|retainer|900|2026-03-01
skif|4102|skif.orangecat.ch|/x/skif|.|-|SKIF GmbH|client-site|live|-|-|2026-04-01
qa-agent-walk|4103|qa-agent-walk.orangecat.ch|/x/qa|.|-|bitbaum|demo|demo|-|-|2026-05-01
ivy-portal|4104|ivy-portal.orangecat.ch|/x/ivy|.|-|bitbaum|demo|live|-|-|2026-05-02
sites|4105|-|/x/sites|.|-|bitbaum|-|live|-|-|-
kivvi|4005|kivvi.orangecat.ch|/x/kivvi|.|kivvi|bitbaum|product|live|-|-|2026-01-01
`);

const project = (id: string, name: string, extra: Partial<RegisterProjectInput> = {}) =>
  ({
    id,
    name,
    slug: name,
    description: `${SECRET_TEXT} ${name}`,
    gitUrl: `https://github.com/bitbaum/${name}.git`,
    ...extra,
  }) satisfies RegisterProjectInput;

// The owner's whole account: hidden rows and listed ones.
const ownerProjects = [
  project("1", "kivvi", { orangecatProjectId: "oc-1", solonOrgSlug: "kivvi-org" }),
  project("2", "hendlar"),
  project("3", "skif"),
  project("4", "qa-agent-walk"),
  project("5", "ivy-portal"),
  project("6", "loki", { liveUrl: "https://loki.example.ch" }),
];
// What getPubliclyListedProjects returns: only what the owner listed.
const listed = ownerProjects.filter((p) => ["kivvi", "loki"].includes(p.name));
const claims = new Map([["kivvi", "kivvi-org"]]);

// ── Signed out: exactly /fleet's rows ──────────────────────────────────────
const pageRows = fleetPageRows(listed, apps, claims, { viewerIsOwner: false });
const publicRows = pageRows.map((r) =>
  publicRegisterRow(r, {
    title: r.name,
    profilePath: publicProfilePath,
    orangecatUrl: r.orangecat ? `https://orangecat.ch/projects/${r.orangecat.projectId}` : null,
  }),
);
const body = publicRegisterPayload(publicRows, {
  solonChecked: true,
  generatedAt: "2026-12-02T00:00:00.000Z",
});
const text = JSON.stringify(body);

ok(
  JSON.stringify(publicRows.map((r) => r.slug)) === JSON.stringify(pageRows.map((r) => r.slug)),
  "the signed-out rows are exactly the rows /fleet lists, in its order",
);
ok(
  publicRows.map((r) => r.slug).join() === "kivvi,loki",
  "only the two listed projects are public",
);
for (const slug of HIDDEN) {
  ok(
    !body.rows.some((r) => r.slug === slug) &&
      !text.includes(`"slug":"${slug}"`) &&
      !text.includes(`/fleet/${slug}`) &&
      !text.includes(`//${slug}.`),
    `signed-out response contains no hidden slug (${slug})`,
  );
}
ok(!text.includes(SECRET_TEXT), "signed-out response carries no description text at all");
ok(!/https:\/\/-/.test(text) && !text.includes('"https://-"'), 'no site "https://-" row');

// Hosted sites with no listed project are the operator's to-do list, not rows.
const withUnlinked = fleetPageRows(listed, apps, claims, { viewerIsOwner: true });
ok(
  withUnlinked.length > pageRows.length,
  "fixture: the owner's /fleet view does mint rows for unlinked sites (so the public view's omission is real)",
);

// No field beyond the public set, at any level.
const rowKeys = new Set<string>(PUBLIC_ROW_FIELDS);
const siteKeys = new Set<string>(PUBLIC_SITE_FIELDS);
for (const r of body.rows) {
  ok(
    Object.keys(r).every((k) => rowKeys.has(k)) && Object.keys(r).length === rowKeys.size,
    `row ${r.slug} has exactly the public fields`,
  );
  if (r.site) {
    ok(
      Object.keys(r.site).every((k) => siteKeys.has(k)) &&
        Object.keys(r.site).length === siteKeys.size,
      `site of ${r.slug} has exactly the public fields`,
    );
  }
}
for (const banned of [
  "description",
  "repo",
  "client",
  "consentedAt",
  "plan",
  "price",
  "owner",
  "hostedApp",
  "loki",
  "projectId",
  "id",
]) {
  ok(!new RegExp(`"${banned}"\\s*:`).test(text), `no "${banned}" key anywhere in the public body`);
}
ok(!text.includes("kivvi-org"), "Solon's organisation slug stays private; only presence shows");
ok(
  Object.keys(body.summary).sort().join() === "orangecat,projects,sites,solon",
  "the public summary counts only public rows",
);

// ── A client's work needs the client's consent, owner's listing or not ─────
const clientListed = fleetPageRows(
  [project("9", "kivvi")],
  parseAppsConf("kivvi|4005|kivvi.orangecat.ch|/x|.|-|RevampIT|client-app|live|-|-|-"),
  undefined,
  { viewerIsOwner: false },
);
ok(clientListed.length === 0, "listed client work without the client's consent is not public");

// ── The owner's full answer is still the whole register ────────────────────
const fullRows = buildFleetRegister(ownerProjects, apps, claims, { audience: "operator" });
const full = fullRegisterPayload(fullRows, {
  solonChecked: true,
  generatedAt: "2026-12-02T00:00:00.000Z",
});
for (const slug of HIDDEN) {
  ok(
    full.rows.some((r) => r.slug === slug),
    `authed response still returns ${slug}`,
  );
}
ok(full.rows.length >= ownerProjects.length, "authed response returns every project");
ok(
  full.rows.every((r) => "description" in r && "repo" in r && "client" in r),
  "authed rows keep every field",
);
ok(full.audience === "operator" && body.audience === "public", "each answer says who it is for");

// ── Who may read the full register ─────────────────────────────────────────
const who = (o: Partial<Parameters<typeof mayReadFullRegister>[0]>) =>
  mayReadFullRegister({
    callerUserId: null,
    ownerUserId: "owner",
    authorization: null,
    cronSecret: "s3cret",
    ...o,
  });
ok(!who({}), "signed out: public answer");
ok(who({ callerUserId: "owner" }), "the owner (session or own ck_ token): full answer");
ok(!who({ callerUserId: "someone-else" }), "another tenant's session: public answer");
ok(who({ authorization: "Bearer s3cret" }), "the control bearer: full answer");
ok(!who({ authorization: "Bearer wrong" }), "a wrong bearer: public answer");
ok(!who({ authorization: "Bearer " }), "an empty bearer: public answer");
ok(
  !who({ authorization: "Bearer undefined", cronSecret: undefined }),
  "no CRON_SECRET configured: a bearer never opens it",
);
ok(!who({ callerUserId: "owner", ownerUserId: null }), "no owner resolved: public answer");

// ── The route is wired to these, and the old public path is gone ───────────
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const route = readFileSync(join(ROOT, "src/app/api/fleet/register/route.ts"), "utf8");
const loader = readFileSync(join(ROOT, "src/lib/register/load-fleet-page.ts"), "utf8");
const page = readFileSync(join(ROOT, "src/app/fleet/page.tsx"), "utf8");
ok(/mayReadFullRegister\(/.test(route), "the route decides the answer with mayReadFullRegister");
ok(/loadPublicRegisterRows\(\)/.test(route), "the signed-out answer comes from the shared loader");
ok(
  /getApiUserId\(\)/.test(route) && /CRON_SECRET/.test(route),
  "the route accepts the owner's session or token, and the control bearer",
);
ok(
  /getUserProjects\(owner\.userId\)/.test(route) &&
    route.indexOf("getUserProjects(") > route.indexOf("if (!full)"),
  "the whole-account query runs only after the public branch has returned",
);
ok(
  /loadFleetPage\(\{ viewerIsOwner \}\)/.test(page) && /getPubliclyListedProjects\(\)/.test(loader),
  "/fleet and the public API read the same listed projects through one loader",
);
ok(
  !/cache-control[^\n]*public[^\n]*\n[^\n]*getUserProjects/i.test(route),
  "the full answer is never marked publicly cacheable",
);
ok(
  /"Cache-Control": "private, no-store"/.test(route) && /Vary: VARY/.test(route),
  "the full answer is private, uncached, and the two answers do not share a cache entry",
);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
