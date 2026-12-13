// Every deep link has a page, and the installed app opens on Loki (redesign
// PRD 2.6, R6). Run: npx tsx scripts/test/deep-links.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { APP_START, DEEP_LINKS, isDeepLink } from "@/config/deep-links";

const appDir = path.resolve("src/app");
const groups = ["", ...fs.readdirSync(appDir).filter((d) => /^\(.+\)$/.test(d))];
/** The page file for a pattern: `:id` is a `[id]` folder under any name. */
function pageFor(pattern: string): boolean {
  const walk = (dir: string, segments: string[]): boolean => {
    // A page, or a route that answers the address itself (the fix walk does).
    if (segments.length === 0) {
      return ["page.tsx", "route.ts"].some((f) => fs.existsSync(path.join(dir, f)));
    }
    const [head, ...rest] = segments;
    if (!fs.existsSync(dir)) return false;
    const next = head.startsWith(":")
      ? fs.readdirSync(dir).filter((d) => /^\[[^.\]]+\]$/.test(d))
      : [head];
    return next.some((d) => walk(path.join(dir, d), rest));
  };
  return groups.some((g) => walk(path.join(appDir, g), pattern.split("/").filter(Boolean)));
}

const patterns = DEEP_LINKS.map((l) => l.pattern);
assert.equal(new Set(patterns).size, patterns.length, "a pattern is listed once");
for (const link of DEEP_LINKS) {
  assert.ok(pageFor(link.pattern), `${link.pattern} is a deep link with no page`);
  assert.ok(link.opens.trim().length > 0);
}
assert.ok(isDeepLink("/projects/abc"));
assert.ok(isDeepLink("/inbox?focus=loki"));
assert.ok(!isDeepLink("/projects/abc/def"));
assert.ok(!isDeepLink("/control"), "an old address is not promised to an app");

// The installed app: opens on Loki, keeps the identity existing installs have.
const manifest = JSON.parse(fs.readFileSync("public/manifest.json", "utf8"));
assert.equal(manifest.start_url, APP_START);
assert.equal(APP_START, "/loki");
assert.ok(isDeepLink(manifest.start_url));
assert.equal(
  manifest.id,
  "/control",
  "the id is the install's identity: changing it makes every installed phone a second app",
);

// The service worker answers a page that cannot be loaded with words, and
// touches nothing else: no cache of private pages, no API answers kept.
const sw = fs.readFileSync("public/sw.js", "utf8");
assert.match(sw, /addEventListener\("fetch"/);
assert.match(sw, /request\.mode !== "navigate"/, "only page loads are answered");
assert.ok(!/caches\.open|cache\.put|cache\.add/.test(sw), "nothing is cached");
assert.match(sw, /You are offline/);
// It is registered when the app loads, not only when someone turns on notifications.
const layout = fs.readFileSync("src/app/layout.tsx", "utf8");
assert.match(layout, /<RegisterServiceWorker \/>/);

console.log("deep-links: ok");
