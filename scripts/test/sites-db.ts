/**
 * A data site is created as one site row plus its version 1, or not at all
 * (src/db/queries/sites.ts), against a real Postgres with migration 0140.
 *
 * Same rules as lane-and-reaper: TEST_DATABASE_URL, or DATABASE_URL in CI.
 */
const target =
  process.env.TEST_DATABASE_URL ??
  (process.env.CI === "true" ? process.env.DATABASE_URL : undefined);
if (!target) {
  console.log(
    "sites-db: SKIP — needs TEST_DATABASE_URL (or CI=true with DATABASE_URL). " +
      "It writes rows, so it never borrows a dev database by default.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main(): Promise<number> {
  const { db } = await import("@/db");
  const { sql } = await import("drizzle-orm");
  const { createSite } = await import("@/db/queries/sites");
  const { parseAppsConf } = await import("@/lib/register/apps-conf");

  let passed = 0;
  const failures: string[] = [];
  async function check(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failures.push(name);
      const cause = (err as { cause?: { message?: string } }).cause?.message;
      console.log(`  ✗ ${name}\n      ${cause ?? (err as Error).message.split("\n")[0]}`);
    }
  }
  function assert(cond: unknown, msg: string): asserts cond {
    if (!cond) throw new Error(msg);
  }

  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const users = await db.execute<{ id: string }>(
    sql`INSERT INTO users (username) VALUES (${`sites-${stamp}`}) RETURNING id`,
  );
  const user = users[0]!.id;
  const projects = await db.execute<{ id: string }>(
    sql`INSERT INTO user_projects (user_id, name) VALUES (${user}, ${`sites-${stamp}`}) RETURNING id`,
  );
  const project = projects[0]!.id;

  const spec = {
    chrome: { name: "Muster", tagline: "Ein Test", footerNote: "Test." },
    pages: [{ path: "", title: "Start", sections: [{ kind: "prose", paragraphs: ["Hallo."] }] }],
  };
  const apps = parseAppsConf("heidi|4025|heidi.orangecat.ch|/x|.|-|bitbaum|product|live|-|-|-");
  const opts = { apps, base: "orangecat.ch" };
  const slug = `t-${stamp}`;

  await check("a site is created with version 1 as its preview", async () => {
    const r = await createSite({ slug, projectId: project, spec, createdBy: user }, opts);
    assert(r.ok, `refused: ${JSON.stringify(r)}`);
    assert(r.site.slug === slug, "slug");
    assert(r.site.state === "preview", `state ${r.site.state}`);
    assert(r.site.channel === "stable", `channel ${r.site.channel}`);
    assert(r.site.noindex === true, "a new site is noindex");
    assert(r.site.publishedVersionId === null, "nothing is published yet");
    assert(r.site.previewVersionId === r.version.id, "preview points at version 1");
    assert(r.version.n === 1, `n ${r.version.n}`);
    assert(r.version.sitekitVersion === "0.7.0", r.version.sitekitVersion);
    assert(r.version.createdBy === user, "created_by");
  });

  await check(
    "the same address twice is refused as taken, and nothing is half-written",
    async () => {
      const before = await db.execute<{ c: number }>(
        sql`SELECT count(*)::int c FROM site_versions`,
      );
      const r = await createSite({ slug, projectId: project, spec, createdBy: user }, opts);
      assert(!r.ok && r.reason === "taken", `got ${JSON.stringify(r)}`);
      const after = await db.execute<{ c: number }>(sql`SELECT count(*)::int c FROM site_versions`);
      assert(after[0]!.c === before[0]!.c, "a version row survived the rolled-back transaction");
    },
  );

  await check("an app's address is refused before anything is written", async () => {
    const r = await createSite({ slug: "heidi", projectId: project, spec, createdBy: user }, opts);
    assert(!r.ok && r.reason === "slug", `got ${JSON.stringify(r)}`);
  });

  await check("an invalid spec is refused with its path", async () => {
    const r = await createSite(
      { slug: `${slug}-b`, projectId: project, spec: { ...spec, pages: [] }, createdBy: user },
      opts,
    );
    assert(
      !r.ok && r.reason === "spec" && r.issues.some((i) => i.path === "pages"),
      JSON.stringify(r),
    );
    const rows = await db.execute(sql`SELECT 1 FROM sites WHERE slug = ${`${slug}-b`}`);
    assert(rows.length === 0, "a site row was written for an invalid spec");
  });

  await check("the database refuses a published site with nothing published", async () => {
    let refused = false;
    await db
      .execute(sql`UPDATE sites SET state = 'published' WHERE slug = ${slug}`)
      .catch(() => (refused = true));
    assert(refused, "state=published with a null published_version_id was accepted");
  });

  await check("a version a site points at cannot be deleted on its own", async () => {
    let refused = false;
    await db
      .execute(
        sql`DELETE FROM site_versions WHERE id = (SELECT preview_version_id FROM sites WHERE slug = ${slug})`,
      )
      .catch(() => (refused = true));
    assert(refused, "the preview version was deleted from under its site");
  });

  await check(
    "publish is one pointer, and deleting a site takes its versions with it",
    async () => {
      await db.execute(
        sql`UPDATE sites SET published_version_id = preview_version_id, state = 'published' WHERE slug = ${slug}`,
      );
      await db.execute(sql`DELETE FROM sites WHERE slug = ${slug}`);
      const left = await db.execute(
        sql`SELECT 1 FROM site_versions v LEFT JOIN sites s ON s.id = v.site_id WHERE s.id IS NULL`,
      );
      assert(left.length === 0, "orphaned versions remain");
    },
  );

  await db.execute(sql`DELETE FROM sites WHERE project_id = ${project}`).catch(() => undefined);
  await db.execute(sql`DELETE FROM user_projects WHERE id = ${project}`).catch(() => undefined);
  await db.execute(sql`DELETE FROM users WHERE id = ${user}`).catch(() => undefined);

  console.log(`\nsites-db: ${passed} passed, ${failures.length} failed`);
  return failures.length ? 1 : 0;
}

void main().then((code) => process.exit(code));
