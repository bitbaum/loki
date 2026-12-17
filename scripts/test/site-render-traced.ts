/**
 * Site pages must be in the release.
 *
 * A site page loads react, react-dom/server and @bitbaum/sitekit from
 * node_modules at run time, so only next.config.ts's outputFileTracingIncludes
 * puts them in the standalone build. Its keys are globs, and a route's own
 * name ("/s/[slug]/[[...path]]") is a glob that matches nothing: "[slug]" is
 * a character class. That shipped once (2026-12-17) and every site page on
 * the live server answered 500 while the build stayed green.
 *
 * What it holds:
 * - no tracing key carries a bracket;
 * - both site routes have a key;
 * - the build check names every file the renderer loads, and reports the
 *   ones a build lacks.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-expect-error — a plain .mjs build script, no types
import { SITE_RENDER_ENTRIES, missingSiteRenderFiles } from "../sites/check-standalone.mjs";

const root = join(import.meta.dirname, "..", "..");
const config = readFileSync(join(root, "next.config.ts"), "utf8");
const block = config.slice(config.indexOf("outputFileTracingIncludes"));
const keys = [...block.matchAll(/^\s*"(\/[^"]+)":/gm)].map((m) => m[1]);

assert.ok(keys.length >= 2, "outputFileTracingIncludes has keys");
for (const key of keys) {
  assert.ok(!key.includes("["), `tracing key ${key} has a bracket, so it matches no route`);
}
assert.ok(keys.includes("/s/*"), "published site pages are traced");
assert.ok(keys.includes("/site-preview/*"), "site previews are traced");

const renderer = readFileSync(join(root, "src/lib/sites/render/html.tsx"), "utf8");
const loaded = [...renderer.matchAll(/load\(at\("([^"]+)"\)\)/g)].map((m) => m[1]);
assert.deepEqual(
  [...loaded].sort(),
  [...SITE_RENDER_ENTRIES].sort(),
  "the build check covers every file the renderer loads",
);

assert.deepEqual(
  missingSiteRenderFiles("/x", (p: string) => !p.includes("sitekit")),
  ["@bitbaum/sitekit/dist/react/index.js"],
);
assert.deepEqual(
  missingSiteRenderFiles("/x", () => true),
  [],
);

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
assert.match(pkg.scripts.postbuild, /check-standalone\.mjs/, "every build runs the check");

console.log("site-render-traced: ok");
