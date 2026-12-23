/**
 * A data site is created as one site row plus its version 1, or not at all
 * (src/db/queries/sites.ts), against a real Postgres with migration 0141.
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
  const q = await import("@/db/queries/sites");
  const { createSite } = q;
  const { createDataSite } = await import("@/lib/sites/data-site");
  const { SITEKIT_VERSION } = await import("@/lib/sites/version");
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
    assert(r.version.sitekitVersion === SITEKIT_VERSION, r.version.sitekitVersion);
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

  // ------------------------------------------------- versions, publish, undo
  const slug2 = `v-${stamp}`;
  const made = await createSite({ slug: slug2, projectId: project, spec, createdBy: user }, opts);
  const siteId = made.ok ? made.site.id : "";

  await check("a new version is n+1 and becomes the preview, not the published one", async () => {
    assert(made.ok, "setup");
    const p1 = await q.publishSiteVersion(siteId);
    assert(p1.ok && p1.version.n === 1, `publish v1: ${JSON.stringify(p1)}`);
    const edited = { ...spec, chrome: { ...spec.chrome, name: "Muster 2" } };
    const v2 = await q.addSiteVersion({ siteId, spec: edited, createdBy: user, note: "rename" });
    assert(v2.ok && v2.version.n === 2, `v2: ${JSON.stringify(v2)}`);
    const row = await q.getSiteWithOwner(siteId);
    assert(row?.site.previewVersionId === (v2.ok ? v2.version.id : ""), "preview moved to v2");
    assert(row?.site.publishedVersionId === (p1.ok ? p1.version.id : ""), "published stayed on v1");
    assert(row?.ownerId === user, "owner resolved through the project");
  });

  await check("an invalid edit is refused with its path and writes nothing", async () => {
    const r = await q.addSiteVersion({ siteId, spec: { pages: [] }, createdBy: user });
    assert(!r.ok && r.reason === "spec", JSON.stringify(r));
    const vs = await q.listSiteVersions(siteId);
    assert(vs.length === 2 && vs[0]!.n === 2, `versions: ${vs.map((v) => v.n)}`);
  });

  await check("publish takes the preview; undo points back at an earlier n", async () => {
    const p2 = await q.publishSiteVersion(siteId);
    assert(p2.ok && p2.version.n === 2, JSON.stringify(p2));
    const undo = await q.publishSiteVersion(siteId, 1);
    assert(
      undo.ok && undo.version.n === 1 && undo.site.state === "published",
      JSON.stringify(undo),
    );
    const none = await q.publishSiteVersion(siteId, 99);
    assert(!none.ok && none.reason === "no-such-version", JSON.stringify(none));
  });

  const theme = {
    palette: {
      surfacePage: "#ffffff",
      surfaceRaised: "#f4f4f2",
      fgPrimary: "#111111",
      fgSecondary: "#333333",
      fgTertiary: "#444444",
      fgMuted: "#555555",
      borderSubtle: "#dddddd",
      borderStrong: "#888888",
      accent: "#1a4d8f",
      statusPositive: "#1b5e20",
      statusWarning: "#7a4f00",
      statusNegative: "#8b1a1a",
    },
    type: { heading: "fraunces", body: "inter" },
  };
  const versionRow = async (n: number) => {
    const rows = await db.execute<{ spec: { chrome: { name: string } }; theme: unknown }>(
      sql`SELECT spec, theme FROM site_versions WHERE site_id = ${siteId} AND n = ${n}`,
    );
    return rows[0]!;
  };

  await check("a new look keeps the words; new words keep the look; null resets it", async () => {
    const v3 = await q.addSiteVersion({ siteId, theme, createdBy: user, note: "new look" });
    assert(v3.ok && v3.version.n === 3, `v3: ${JSON.stringify(v3)}`);
    const r3 = await versionRow(3);
    assert(r3.spec.chrome.name === "Muster 2", `words carried: ${r3.spec.chrome.name}`);
    assert(JSON.stringify(r3.theme).includes("#1a4d8f"), "the look was stored");
    const edited = { ...spec, chrome: { ...spec.chrome, name: "Muster 4" } };
    const v4 = await q.addSiteVersion({ siteId, spec: edited, createdBy: user });
    assert(v4.ok && v4.version.n === 4, `v4: ${JSON.stringify(v4)}`);
    const r4 = await versionRow(4);
    assert(r4.spec.chrome.name === "Muster 4", "new words");
    assert(JSON.stringify(r4.theme) === JSON.stringify(r3.theme), "the look carried over");
    const v5 = await q.addSiteVersion({ siteId, theme: null, createdBy: user });
    assert(v5.ok && v5.version.n === 5, `v5: ${JSON.stringify(v5)}`);
    const r5 = await versionRow(5);
    assert(r5.theme === null && r5.spec.chrome.name === "Muster 4", "reset look, kept words");
  });

  await check("an unreadable look and an empty edit are refused and write nothing", async () => {
    const grey = { ...theme, palette: { ...theme.palette, fgPrimary: "#eeeeee" } };
    const bad = await q.addSiteVersion({ siteId, theme: grey, createdBy: user });
    assert(
      !bad.ok && bad.reason === "spec" && bad.issues.some((i) => i.path.startsWith("theme")),
      JSON.stringify(bad),
    );
    const empty = await q.addSiteVersion({ siteId, createdBy: user });
    assert(!empty.ok && empty.reason === "spec", JSON.stringify(empty));
    const vs = await q.listSiteVersions(siteId);
    assert(vs[0]!.n === 5, `versions: ${vs.map((v) => v.n)}`);
  });

  await check("offline and back; a deleted site takes no new version", async () => {
    assert((await q.setSiteState(siteId, "offline"))?.state === "offline", "offline");
    assert((await q.setSiteState(siteId, "published"))?.state === "published", "restored");
    await q.setSiteState(siteId, "deleted");
    const r = await q.addSiteVersion({ siteId, spec, createdBy: user });
    assert(!r.ok && r.reason === "gone", JSON.stringify(r));
  });

  await check("the daily count sees this user's new sites", async () => {
    const since = new Date(Date.now() - 60_000);
    const before = await q.countSitesCreatedSince(user, since);
    const extra = await createSite(
      { slug: `c-${stamp}`, projectId: project, spec, createdBy: user },
      opts,
    );
    assert(extra.ok, "setup");
    const after = await q.countSitesCreatedSince(user, since);
    assert(after === before + 1, `count ${before} → ${after}`);
    assert(
      (await q.countSitesCreatedSince(user, new Date(Date.now() + 60_000))) === 0,
      "future window is empty",
    );
  });

  await check(
    "own domains: verified once, refreshed on re-verify, never moved to another site",
    async () => {
      const a = await createSite(
        { slug: `da-${stamp}`, projectId: project, spec, createdBy: user },
        opts,
      );
      const b = await createSite(
        { slug: `db-${stamp}`, projectId: project, spec, createdBy: user },
        opts,
      );
      assert(a.ok && b.ok, "setup");
      const host = `${stamp}.example`;
      await q.verifySiteDomain(a.site.id, host);
      const first = (await q.listSiteDomains(a.site.id))[0];
      assert(first?.host === host && first.verifiedAt, "recorded with a time");
      await q.verifySiteDomain(a.site.id, host);
      assert((await q.listSiteDomains(a.site.id)).length === 1, "re-verify does not duplicate");
      await q.verifySiteDomain(b.site.id, host);
      assert(
        (await q.siteDomainOwner(host)) === a.site.id,
        "another site could take a verified host",
      );
      assert((await q.listSiteDomains(b.site.id)).length === 0, "the other site got a row");
      assert(!(await q.removeSiteDomain(b.site.id, host)), "the other site could release it");
      assert(await q.removeSiteDomain(a.site.id, host), "the owner releases it");
      assert((await q.siteDomainOwner(host)) === null, "released");
    },
  );

  await check(
    "createDataSite: project + row + preview url; a taken address leaves no project",
    async () => {
      const slug3 = `d-${stamp}`;
      const r = await createDataSite(
        user,
        { slug: slug3, title: "Bäckerei Test" },
        { baseDomain: "orangecat.ch" },
      );
      assert(r.ok && r.previewUrl.endsWith(`/${r.siteId}`), JSON.stringify(r));
      const before = await db.execute<{ c: number }>(
        sql`SELECT count(*)::int c FROM user_projects WHERE user_id = ${user}`,
      );
      const again = await createDataSite(
        user,
        { slug: slug3, title: "x" },
        { baseDomain: "orangecat.ch" },
      );
      assert(!again.ok && again.status === 409, JSON.stringify(again));
      const after = await db.execute<{ c: number }>(
        sql`SELECT count(*)::int c FROM user_projects WHERE user_id = ${user}`,
      );
      assert(after[0]!.c === before[0]!.c, "a refused address left a project behind");
    },
  );

  await check(
    "contact details become one new preview version, and the public one stays",
    async () => {
      const { saveSiteContact } = await import("@/lib/sites/first-site");
      const { contactOf } = await import("@/lib/sites/contact");
      // The site the check above made: this user may make no more today.
      const site = await q.getSiteBySlug(`d-${stamp}`);
      assert(site, "the site made above");
      const saved = await saveSiteContact(user, site, { phone: "044 000 00 00" });
      assert(saved.ok && saved.n === 2, JSON.stringify(saved));
      // An agent passing one detail on keeps the others.
      const more = await saveSiteContact(user, site, { hours: ["Mo 09:00–12:00"] }, { keep: true });
      assert(more.ok && more.n === 3, JSON.stringify(more));
      const now = await q.getSiteVersionBody(site.id);
      const has = JSON.stringify(contactOf(now!.spec as Parameters<typeof contactOf>[0]));
      assert(has === '{"phone":"044 000 00 00","hours":["Mo 09:00–12:00"]}', has);
      const after = (await q.getSiteWithOwner(site.id))!.site;
      assert(after.publishedVersionId === null, "nothing went public by itself");
    },
  );

  await db
    .execute(
      sql`DELETE FROM sites WHERE project_id IN (SELECT id FROM user_projects WHERE user_id = ${user})`,
    )
    .catch(() => undefined);
  await db.execute(sql`DELETE FROM user_projects WHERE user_id = ${user}`).catch(() => undefined);
  await db.execute(sql`DELETE FROM sites WHERE project_id = ${project}`).catch(() => undefined);
  await db.execute(sql`DELETE FROM user_projects WHERE id = ${project}`).catch(() => undefined);
  await db.execute(sql`DELETE FROM users WHERE id = ${user}`).catch(() => undefined);

  console.log(`\nsites-db: ${passed} passed, ${failures.length} failed`);
  return failures.length ? 1 : 0;
}

void main().then((code) => process.exit(code));
