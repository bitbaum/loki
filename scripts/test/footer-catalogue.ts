/**
 * The footer of every public page lists the projects /fleet lists.
 *
 * On 2026-12-26 the fleet map and the profile had stopped naming unlisted
 * projects, and the footer still did ("nerd", "studio"), and called revamp-info
 * "Hirnli": it drew a second list, generated from the hosting register.
 *
 * This renders the real footer and the real /fleet through the real loader. The
 * database is a stand-in that applies the `column = value` conditions of the
 * query it is given, so dropping the consent condition fails here.
 *
 * Run: npx tsx scripts/test/footer-catalogue.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type Module from "node:module";
import { Writable } from "node:stream";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server";
import { getTableColumns, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { FLEET_SITE_COPY } from "@/config/fleet-site-copy";
import { userProjects } from "@/db/schema/user-projects";

const project = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  userId: "owner",
  name,
  slug: name,
  description: "PRIVATE-BRIEF",
  gitUrl: `https://github.com/bitbaum/${name}`,
  hostedApp: null,
  isActive: true,
  listedPublicly: true,
  clientWork: false,
  portfolioConsentAt: null,
  ...over,
});
const rows = [
  project("1", "heidi"),
  // Its reviewed copy carries another name ("Hirnli"); its card does not.
  project("2", "revamp-info"),
  // A live site of ours that nobody listed.
  project("3", "nerd", { listedPublicly: false }),
  project("4", "plain"), // listed: no reviewed line, no site
  project("5", "retired", { isActive: false }),
];
let database: "up" | "down" = "up";

const fieldOf = new Map(Object.entries(getTableColumns(userProjects)).map(([k, c]) => [c.name, k]));
function matching(where?: SQL) {
  if (database === "down") throw new Error("no database");
  if (!where) return rows;
  const { sql, params } = new PgDialect().sqlToQuery(where);
  const wants = [...sql.matchAll(/"user_projects"\."(\w+)" = \$(\d+)/g)];
  return rows.filter((r) =>
    wants.every(
      ([, column, n]) =>
        (r as Record<string, unknown>)[fieldOf.get(column!)!] === params[Number(n) - 1],
    ),
  );
}

function stub(path: string, exports: Record<string, unknown>) {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, paths: [], exports } as unknown as Module;
}
type Shell = Record<"title" | "lede" | "facts" | "actions" | "children", ReactNode>;
stub("../../src/db", {
  db: {
    select: () => ({
      from: () => ({ where: (where?: SQL) => ({ orderBy: async () => matching(where) }) }),
    }),
  },
});
stub("../../src/components/public/PublicPage", {
  PublicPage: (p: Shell) =>
    createElement(Fragment, null, p.title, p.lede, p.facts, p.actions, p.children),
});
stub("../../src/components/public/FinalCta", { FinalCta: () => null });
stub("../../src/components/public/FleetSortMenu", { FleetSortMenu: () => null });
stub("../../src/lib/session", { getSessionUserId: async () => null });
stub("../../src/db/queries/frontier", { getSelfImprovementTarget: async () => null });
stub("../../src/lib/register/solon", {
  solonClaims: async () => ({ checked: true, claims: new Map() }),
});
stub("../../src/lib/register/orangecat", {
  orangecatProjectsThatResolve: async () => ({ live: new Set() }),
});

/** The whole page once its promises are in, as a crawler reads it. */
function rendered(element: ReactNode): Promise<string> {
  return new Promise((resolve, reject) => {
    let html = "";
    const sink = new Writable({
      write(chunk, _encoding, done) {
        html += chunk;
        done();
      },
      final(done) {
        resolve(html);
        done();
      },
    });
    const { pipe } = renderToPipeableStream(element, {
      onAllReady: () => pipe(sink),
      onError: reject,
    });
  });
}

const text = (html: string) => html.replace(/<[^>]+>/g, "").trim();
const names = (html: string, className: string) =>
  [...html.matchAll(new RegExp(`class="${className}"[^>]*>(.*?)</`, "g"))].map((m) => text(m[1]!));

async function main() {
  const { PublicFooter } = await import("../../src/components/public/PublicFooter");
  const { ListedProjectsProvider } = await import("../../src/components/public/ListedProjects");
  const { footerProjects } = await import("../../src/lib/register/footer-projects");
  const { default: FleetPage } = await import("../../src/app/fleet/page");
  const Provider = ListedProjectsProvider as (p: {
    projects: ReturnType<typeof footerProjects>;
    children?: ReactNode;
  }) => ReactNode;
  const footer = () =>
    rendered(createElement(Provider, { projects: footerProjects() }, createElement(PublicFooter)));

  const html = await footer();
  const fleet = renderToStaticMarkup(await FleetPage({ searchParams: Promise.resolve({}) }));

  const inFooter = names(html, "ui-public-footer-fleet-name");
  const onFleet = names(fleet, "ui-public-fleet-name");
  assert.equal(onFleet.length, 3, "the fixture lists three projects");
  assert.deepEqual([...inFooter].sort(), [...onFleet].sort());
  for (const [where, page] of [
    ["the footer", html],
    ["/fleet", fleet],
  ] as const) {
    assert.doesNotMatch(page, /nerd|retired|PRIVATE/i, `${where} names nothing unlisted`);
    assert.doesNotMatch(page, /hirnli/i, `${where} calls revamp-info what its card does`);
  }
  console.log("  ✓ the footer and /fleet list the same projects, by the same names");

  assert.deepEqual(names(html, "ui-public-footer-fleet-blurb").sort(), [
    FLEET_SITE_COPY["revamp-info"]!.blurb,
    FLEET_SITE_COPY.heidi!.blurb,
  ]);
  assert.match(html, /href="\/fleet\/plain"/, "no site: its /fleet page is the link");
  console.log("  ✓ a project shows its reviewed line, or none");

  const summary = /<summary[^>]*>(.*?)<\/summary>/.exec(html)![1]!;
  assert.match(text(summary), /^3 projects /);
  console.log("  ✓ the count is the number of rows");

  database = "down";
  const logged = console.error;
  console.error = () => {};
  const without = await footer();
  console.error = logged;
  assert.doesNotMatch(without, /<details/);
  assert.match(without, /href="\/fleet"/);
  console.log("  ✓ without a database the footer still renders, with its link to /fleet");

  const layout = readFileSync("src/app/layout.tsx", "utf8");
  assert.match(layout, /<ListedProjectsProvider projects=\{footerProjects\(\)\}>/);
  console.log("  ✓ the root layout hands the list to every page");
}

main().then(
  () => console.log("footer-catalogue: ok"),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
