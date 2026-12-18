/**
 * /ecosystem goes to /fleet, for everyone, for good.
 *
 * QA, 2026-12-18: /ecosystem answered 404 signed in and bounced to /sign-in
 * signed out — it had no page, and the proxy guards every path it does not
 * know. The fleet map lives at /fleet. A next.config redirect runs before the
 * proxy, so one permanent row in the redirects table serves both audiences.
 *
 * Run: npx tsx scripts/test/ecosystem-redirect.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { WIRED_REDIRECTS } from "../../src/config/redirects";

let pass = 0;
function check(name: string, fn: () => void) {
  fn();
  pass++;
  console.log(`  ✓ ${name}`);
}

check("/ecosystem is a wired, permanent redirect to /fleet", () => {
  const row = WIRED_REDIRECTS.find((r) => r.from === "/ecosystem");
  assert.ok(row, "/ecosystem is in the wired redirects");
  assert.equal(row.to, "/fleet");
  assert.equal(row.permanent, true);
});

check("next.config.ts serves the wired redirects table", () => {
  const config = readFileSync("next.config.ts", "utf8");
  assert.match(config, /async redirects\(\)/);
  assert.match(config, /\.\.\.WIRED_REDIRECTS\.map\(/);
});

check("/fleet needs no sign-in, so the redirect lands signed-out readers on the map", () => {
  const proxy = readFileSync("src/proxy.ts", "utf8");
  assert.match(proxy, /\|fleet\|/);
});

check("no page under src/app/ecosystem competes with the redirect", () => {
  assert.equal(existsSync("src/app/ecosystem"), false);
});

check("no in-app link points at /ecosystem", () => {
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|mdx?)$/.test(name)) {
        const text = readFileSync(p, "utf8");
        if (/["'`(]\/ecosystem(?=[/"'`)?#\s])/.test(text)) hits.push(p);
      }
    }
  };
  for (const root of ["src", "content"]) if (existsSync(root)) walk(root);
  // The redirects table names it as an old address; that is the one place.
  assert.deepEqual(
    hits.filter((p) => p !== join("src", "config", "redirects.ts")),
    [],
  );
});

console.log(`\necosystem-redirect: ${pass} passed`);
