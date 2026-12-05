/**
 * The whole data-site loop, across both processes: Loki writes the rows
 * (createDataSite, addSiteVersion, publishSiteVersion) and the sites engine
 * (bitbaum/sites) serves them — preview → edit words → edit look → publish →
 * undo — with nothing built or deployed in between.
 *
 * Needs both a throwaway database and a running engine pointed at it:
 *   TEST_DATABASE_URL=postgres://…  SITES_ENGINE_URL=http://127.0.0.1:4042
 * The engine is asked as Caddy would ask it, with the public Host header.
 * Without both variables it skips: it writes rows, and it needs the engine.
 */
import http from "node:http";

const target = process.env.TEST_DATABASE_URL;
const engine = process.env.SITES_ENGINE_URL;
if (!target || !engine) {
  console.log(
    "sites-engine-e2e: SKIP — needs TEST_DATABASE_URL and SITES_ENGINE_URL (a sites engine " +
      "reading that same database). See SITES_STATUS.md, 'Run it locally'.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;
const BASE = process.env.LOKI_SITES_BASE_DOMAIN ?? "orangecat.ch";

/** GET through the engine with the Host a visitor's request would carry. */
function visit(host: string, path: string): Promise<{ status: number; body: string }> {
  const u = new URL(path, engine);
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: u.hostname, port: u.port, path: u.pathname, headers: { host } },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.setTimeout(60_000, () => req.destroy(new Error(`timeout ${host}${path}`)));
    req.on("error", reject);
    req.end();
  });
}

async function main(): Promise<number> {
  const { db } = await import("@/db");
  const { sql } = await import("drizzle-orm");
  const q = await import("@/db/queries/sites");
  const { createDataSite } = await import("@/lib/sites/data-site");
  const { sitesPreviewHost } = await import("@/lib/sites/kinds");

  let passed = 0;
  const failures: string[] = [];
  async function check(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failures.push(name);
      console.log(`  ✗ ${name}\n      ${(err as Error).message.split("\n")[0]}`);
    }
  }
  function assert(cond: unknown, msg: string): asserts cond {
    if (!cond) throw new Error(msg);
  }

  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const users = await db.execute<{ id: string }>(
    sql`INSERT INTO users (username) VALUES (${`sites-e2e-${stamp}`}) RETURNING id`,
  );
  const user = users[0]!.id;
  const slug = `e2e-${stamp}`;
  const publicHost = `${slug}.${BASE}`;
  const previewHost = sitesPreviewHost();
  let siteId = "";

  const words = (name: string, line: string) => ({
    chrome: { name, tagline: name, footerNote: name },
    pages: [
      {
        path: "",
        title: name,
        sections: [{ kind: "hero", statement: name, lead: [line] }],
      },
    ],
  });
  const look = {
    palette: {
      surfacePage: "#fffdf8",
      surfaceRaised: "#f4f1ea",
      fgPrimary: "#1c1a17",
      fgSecondary: "#3b3833",
      fgTertiary: "#4a463f",
      fgMuted: "#57524a",
      borderSubtle: "#e2ddd2",
      borderStrong: "#8a8478",
      accent: "#7b2d26",
      statusPositive: "#1b5e20",
      statusWarning: "#7a4f00",
      statusNegative: "#8b1a1a",
    },
    type: { heading: "fraunces", body: "inter" },
  };

  await check("a new site is a row, and its preview answers at once", async () => {
    const r = await createDataSite(user, { slug, title: "Bäckerei Probe" }, { baseDomain: BASE });
    assert(r.ok, JSON.stringify(r));
    siteId = r.siteId;
    const page = await visit(previewHost, `/${siteId}`);
    assert(page.status === 200, `preview ${page.status}`);
    assert(page.body.includes("Bäckerei Probe"), "preview shows the site's name");
    assert(page.body.includes("noindex"), "a preview is never indexed");
  });

  await check("nothing is public before Publish", async () => {
    const page = await visit(publicHost, "/");
    assert(page.status === 404, `public before publish: ${page.status}`);
  });

  await check("new words show in the preview, not on the public address", async () => {
    const v2 = await q.addSiteVersion({
      siteId,
      spec: words("Bäckerei Probe", "Frisches Brot ab sieben Uhr."),
      createdBy: user,
      note: "words",
    });
    assert(v2.ok && v2.version.n === 2, JSON.stringify(v2));
    const page = await visit(previewHost, `/${siteId}`);
    assert(page.body.includes("Frisches Brot ab sieben Uhr."), "preview shows the new words");
  });

  await check("Publish puts the preview on the public address", async () => {
    const p = await q.publishSiteVersion(siteId);
    assert(p.ok && p.version.n === 2, JSON.stringify(p));
    const page = await visit(publicHost, "/");
    assert(page.status === 200, `public ${page.status}`);
    assert(page.body.includes("Frisches Brot ab sieben Uhr."), "public shows version 2");
  });

  await check("a new look shows in the preview first, keeping the words", async () => {
    const v3 = await q.addSiteVersion({ siteId, theme: look, createdBy: user, note: "look" });
    assert(v3.ok && v3.version.n === 3, JSON.stringify(v3));
    const preview = await visit(previewHost, `/${siteId}`);
    assert(preview.body.toLowerCase().includes("#7b2d26"), "preview carries the new accent");
    assert(preview.body.includes("Frisches Brot ab sieben Uhr."), "the words carried over");
    const pub = await visit(publicHost, "/");
    assert(!pub.body.toLowerCase().includes("#7b2d26"), "public is unchanged until Publish");
  });

  await check("publish the look, then Undo goes back to the version before", async () => {
    const p3 = await q.publishSiteVersion(siteId);
    assert(p3.ok && p3.version.n === 3, JSON.stringify(p3));
    const after = await visit(publicHost, "/");
    assert(after.body.toLowerCase().includes("#7b2d26"), "public shows the new look");
    const undo = await q.publishSiteVersion(siteId, 2);
    assert(undo.ok && undo.version.n === 2, JSON.stringify(undo));
    const back = await visit(publicHost, "/");
    assert(back.status === 200 && !back.body.toLowerCase().includes("#7b2d26"), "look undone");
    assert(back.body.includes("Frisches Brot ab sieben Uhr."), "words of version 2 remain");
  });

  await check("offline takes it off the public address; published brings it back", async () => {
    await q.setSiteState(siteId, "offline");
    assert((await visit(publicHost, "/")).status === 404, "offline is 404");
    await q.setSiteState(siteId, "published");
    assert((await visit(publicHost, "/")).status === 200, "back online");
  });

  await db
    .execute(
      sql`DELETE FROM sites WHERE project_id IN (SELECT id FROM user_projects WHERE user_id = ${user})`,
    )
    .catch(() => undefined);
  await db.execute(sql`DELETE FROM user_projects WHERE user_id = ${user}`).catch(() => undefined);
  await db.execute(sql`DELETE FROM users WHERE id = ${user}`).catch(() => undefined);

  console.log(`\nsites-engine-e2e: ${passed} passed, ${failures.length} failed`);
  return failures.length ? 1 : 0;
}

void main().then((code) => process.exit(code));
