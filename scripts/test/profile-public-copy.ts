/**
 * /u/<username> shows the projects its owner listed on /fleet, and says of each
 * only its reviewed line.
 *
 * On 2026-12-26 the fleet map had stopped publishing unlisted projects and
 * stored descriptions, and /u/cato still printed both.
 *
 * This renders the real page and its share picture through the real queries.
 * The database is a stand-in that applies the `column = value` conditions of
 * the query it is given, so dropping the consent condition fails here.
 *
 * Run: npx tsx scripts/test/profile-public-copy.ts
 */
import assert from "node:assert/strict";
import type Module from "node:module";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getTableColumns, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { FLEET_SITE_COPY } from "@/config/fleet-site-copy";
import { userProjects } from "@/db/schema/user-projects";

const BRIEF = "PRIVATE-BRIEF: the housing case of Jane Placeholder";
/** The brief, and the unlisted project under any spelling. */
const PRIVATE = /PRIVATE-|Jane|housing|hidden.?case|CRON_SECRET/i;

const project = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  userId: "owner",
  name,
  slug: name,
  title: null,
  description: BRIEF,
  gitUrl: `https://github.com/bitbaum/${name}`,
  hostedApp: null,
  stack: "Next.js · Postgres. Reads CRON_SECRET.",
  isActive: true,
  listedPublicly: true,
  featuredAt: null,
  clientWork: false,
  portfolioConsentAt: null,
  ...over,
});
const rows = [
  project("1", "heidi"), // reviewed copy
  project("2", "plain"), // listed, no reviewed copy
  project("3", "hidden-case", { listedPublicly: false, featuredAt: new Date() }),
  project("4", "retired", { isActive: false }),
  project("5", "someone-elses", { userId: "other" }),
];

const fieldOf = new Map(Object.entries(getTableColumns(userProjects)).map(([k, c]) => [c.name, k]));
function matching(where?: SQL) {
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
const db = {
  select: () => ({
    from: () => ({ where: (where?: SQL) => ({ orderBy: async () => matching(where) }) }),
  }),
};

function stub(path: string, exports: Record<string, unknown>) {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, paths: [], exports } as unknown as Module;
}
const owner = {
  id: "owner",
  username: "cato",
  name: "Cato",
  image: null,
  profilePublic: true,
  isDefault: false,
};
let counted: string[] = [];
let picture: ReactNode = null;
stub("../../src/db", { db });
stub("../../src/db/queries/users", { getUserByUsername: async () => owner });
stub("../../src/db/queries/orchestration-runs", {
  listShippedTimes: async (_user: string, names: string[]) => {
    counted = names;
    return [];
  },
});
stub("../../src/db/queries/today", {
  getRecentOrchestrationRuns: async () =>
    ["heidi", "hidden-case"].map((projectKey) => ({
      id: projectKey,
      projectKey,
      state: "closed",
      finishedAt: new Date(),
    })),
});
stub("../../src/lib/session", { getSessionUserId: async () => null });
stub("../../src/components/public/PublicSurface", {
  PublicSurface: (p: { children: ReactNode }) => createElement(Fragment, null, p.children),
});
stub("../../src/components/public/PublicHeaderActions", { PublicHeaderActions: () => null });
stub("next/og", {
  ImageResponse: class {
    constructor(element: ReactNode) {
      picture = element;
    }
  },
});

async function main() {
  const params = Promise.resolve({ username: "cato" });
  const { default: ProfilePage } = await import("../../src/app/u/[username]/page");
  const html = renderToStaticMarkup(await ProfilePage({ params }));

  assert.equal(html.match(PRIVATE)?.[0], undefined, "/u/cato");
  assert.deepEqual(
    [...html.matchAll(/href="https:\/\/github\.com\/bitbaum\/([^"]+)"/g)].map((m) => m[1]),
    ["heidi", "plain"],
    "only this person's listed, active projects",
  );
  assert.match(html, /Public projects<\/dt><dd>2<\/dd>/);
  console.log("  ✓ an unlisted project, its runs and every stored description stay off the page");

  assert.ok(html.includes(FLEET_SITE_COPY.heidi!.blurb));
  assert.equal(html.match(/line-clamp-2/g)?.length, 1, "no reviewed line, no description");
  assert.match(html, />Postgres\.?<|>Next\.js</);
  console.log("  ✓ a project shows its reviewed line, or none");

  assert.deepEqual(counted, ["heidi", "plain"], "shipped work is counted for shown projects only");

  const { getPubliclyListedProjects } = await import("../../src/db/queries/user-projects");
  assert.deepEqual(
    (await getPubliclyListedProjects()).filter((p) => p.userId === "owner").map((p) => p.name),
    ["heidi", "plain"],
  );
  console.log("  ✓ it is the list /fleet reads");

  const { default: image } = await import("../../src/app/u/[username]/opengraph-image");
  await image({ params });
  assert.match(renderToStaticMarkup(picture), /2 public projects/);
  console.log("  ✓ the share picture counts the same projects");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
