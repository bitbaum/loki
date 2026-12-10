// What the redesign must not break (PRD 5.1, R4): the addresses people
// already hold in mails, Telegram messages and on other sites, every other
// route, and every background job.
//
//   1. Each address in 5.1 still has a page or a handler.
//   2. The full list of routes equals a checked snapshot, so a route that
//      disappears or appears does so on purpose, in the same change.
//   3. The cron list equals the same snapshot, and every cron handler checks
//      the cron secret before it does anything.
//
// That no API route loses its sign-in check is scripts/test/api-route-auth.ts.
//
// Run: npx tsx scripts/test/must-keep-working.ts
// A deliberate change: UPDATE_ROUTE_SNAPSHOT=1 npx tsx scripts/test/must-keep-working.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const APP = "src/app";
const SNAPSHOT = "scripts/test/fixtures/route-snapshot.json";

/** A file's address: route groups dropped, the rest as Next reads it. */
function addressOf(file: string): string {
  const parts = path
    .relative(APP, path.dirname(file))
    .split(path.sep)
    .filter((p) => p && !/^\(.*\)$/.test(p));
  return "/" + parts.join("/");
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/^(page|route)\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = walk(APP);
const routes = [
  ...new Set(
    files.map((f) => `${addressOf(f)} ${path.basename(f).startsWith("page") ? "page" : "handler"}`),
  ),
].sort();
const addresses = new Set(routes.map((r) => r.split(" ")[0]));

// ── 1. The addresses people hold ────────────────────────────────────────────
const MUST_KEEP = [
  "/p/[slug]/[[...path]]",
  "/w/[token]",
  "/feedback/[id]/watch-fix",
  "/a/[token]",
  "/f/[token]",
  "/claim-feedback",
  "/share/project/[token]",
  "/share/task/[token]",
  "/waitlist/confirm",
  "/waitlist/leave",
  "/projects/go/[name]",
  "/studio/left",
  "/studio/return",
  "/studio-private",
  "/.well-known/oauth-protected-resource",
  "/api/mcp",
  "/rss.xml",
  "/thoughts/rss.xml",
];
for (const address of MUST_KEEP) {
  assert.ok(addresses.has(address), `${address} is in mails and messages already sent; it is gone`);
}
// Links in sent mails whose last part is a token: any address under these.
for (const prefix of ["/invite/", "/verify-email/", "/reset-password/"]) {
  assert.ok(
    [...addresses].some((a) => a.startsWith(prefix)),
    `nothing answers under ${prefix}; links in sent mails would break`,
  );
}

// ── 2 and 3. The snapshot ───────────────────────────────────────────────────
const crons = fs
  .readdirSync(path.join(APP, "api/crons"), { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(APP, "api/crons", e.name, "route.ts")))
  .map((e) => e.name)
  .sort();
const current = { routes, crons };

if (process.env.UPDATE_ROUTE_SNAPSHOT === "1") {
  fs.writeFileSync(SNAPSHOT, JSON.stringify(current, null, 2) + "\n");
  console.log(
    `must-keep-working: snapshot written (${routes.length} routes, ${crons.length} crons)`,
  );
  process.exit(0);
}

const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT, "utf8")) as typeof current;
const diff = (now: string[], then: string[]) => ({
  gone: then.filter((r) => !now.includes(r)),
  added: now.filter((r) => !then.includes(r)),
});
for (const [what, d] of [
  ["route", diff(routes, snapshot.routes)],
  ["cron", diff(crons, snapshot.crons)],
] as const) {
  assert.deepEqual(
    d,
    { gone: [], added: [] },
    `The ${what} list changed. If that is meant, run with UPDATE_ROUTE_SNAPSHOT=1 and commit the snapshot with the change.`,
  );
}

// Every cron checks the secret. `run` is the owner's own "run it now" button,
// behind the sign-in instead.
const SIGNED_IN_INSTEAD = new Set(["run"]);
for (const cron of crons) {
  const source = fs.readFileSync(path.join(APP, "api/crons", cron, "route.ts"), "utf8");
  if (SIGNED_IN_INSTEAD.has(cron)) {
    assert.match(source, /Unauthorized/, `crons/${cron} must refuse a signed-out call`);
    continue;
  }
  assert.match(source, /requireCronAuth\(/, `crons/${cron} does not check the cron secret`);
}

console.log(`must-keep-working: ok (${routes.length} routes, ${crons.length} crons)`);
