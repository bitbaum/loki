/**
 * A page on another website cannot write to Loki with the reader's cookie
 * (lib/auth/same-origin.ts), a site served from a neighbouring address
 * included; runners, apps and webhooks are untouched. And the proxy asks this
 * on every route that reads a session, the ones outside its sign-in gate too.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { isCrossSiteWrite } from "@/lib/auth/same-origin";

const SITE = "https://loki.example.org";
const ask = (method: string, headers: Record<string, string>) =>
  isCrossSiteWrite({ method, headers: new Headers(headers) }, SITE);
const cookie = "session=abc";

// Refused: every way a browser reports a write another site started.
for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
  assert.ok(ask(method, { cookie, "sec-fetch-site": "cross-site", origin: "https://evil.test" }));
  // Ben's site is served beside Loki, so the browser calls it same-site.
  assert.ok(
    ask(method, { cookie, "sec-fetch-site": "same-site", origin: "https://ben.example.org" }),
  );
}
assert.ok(ask("POST", { cookie, origin: "https://ben.example.org" }), "an older browser");
assert.ok(ask("POST", { cookie, origin: "null" }), "a sandboxed page");
assert.ok(ask("POST", { cookie, "sec-fetch-site": "same-site" }), "no origin to vouch for it");
assert.ok(ask("POST", { cookie, origin: "https://loki.example.org.evil.test" }));

// Allowed.
assert.ok(!ask("POST", { cookie, "sec-fetch-site": "same-origin", origin: SITE }));
assert.ok(!ask("POST", { cookie, "sec-fetch-site": "none" }), "typed by the person");
assert.ok(!ask("POST", { cookie, origin: SITE }), "an older browser on Loki itself");
assert.ok(
  !ask("POST", { cookie, origin: "http://localhost:3000", host: "localhost:3000" }),
  "a local copy answers at its own address",
);
assert.ok(!ask("GET", { cookie, "sec-fetch-site": "cross-site", origin: "https://evil.test" }));
assert.ok(
  !ask("POST", { "sec-fetch-site": "cross-site", origin: "https://shop.test" }),
  "a widget",
);
assert.ok(
  !ask("POST", { cookie, authorization: "Bearer ck_x", origin: "https://evil.test" }),
  "a runner's token",
);
assert.ok(!ask("POST", { cookie }), "a program, not a browser");

// Every route that writes on a cookie session is behind the question.
const proxy = readFileSync("src/proxy.ts", "utf8");
const gate = /"(\/\(\(\?!(?:[^"\\]|\\.)*)"/.exec(proxy)?.[1]?.replace(/\\\\/g, "\\");
const own = /const ORIGIN_ONLY =\s*\/(.+)\/;/.exec(proxy)?.[1];
assert.ok(gate && own, "both patterns are in src/proxy.ts");
const gated = new RegExp(`^${gate}$`);
const originOnly = new RegExp(own);
const listed = [...proxy.matchAll(/^\s*"(\/api\/[^"]+)",$/gm)].map(
  (m) => new RegExp(`^${m[1].replace("/:path*", "(?:/.+)?").replace("/:path+", "/.+")}$`),
);
assert.equal(listed.length, 8);

/** Read the session and are reached without either pattern, each for a reason. */
const ASKS_ITSELF = new Set(["/api/beacon/transcribe"]);

const root = "src/app/api";
let asked = 0;
const open: string[] = [];
for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
  if (path.basename(file) !== "route.ts") continue;
  const src = readFileSync(path.join(root, file), "utf8");
  const url = `/api/${path.dirname(file).replace(/\[[^\]]+\]/g, "x")}`;
  if (originOnly.test(url)) {
    assert.ok(!gated.test(url), `${url}: the origin list never opens a route behind sign-in`);
    assert.ok(
      listed.some((r) => r.test(url)),
      `${url}: named in config.matcher too`,
    );
  }
  const writes = /export (?:async function|const) (?:POST|PUT|PATCH|DELETE)\b/.test(src);
  const session =
    /\b(?:getSessionUserId|getApiUserId|getApiActor|getPersonSessionUserId|requirePrivateApiAccess\w*)\(/.test(
      src,
    );
  if (!writes || !session) continue;
  asked++;
  if (ASKS_ITSELF.has(url)) assert.match(src, /isCrossSiteWrite\(req, siteUrl\(\)\)/);
  else if (!gated.test(url) && !originOnly.test(url)) open.push(url);
}
assert.deepEqual(open, [], "these take writes from any website");
assert.ok(asked > 100, `only ${asked} routes seen`);

console.log(`same-origin: ok (${asked} routes)`);
