/**
 * No file under src/ that nothing in the product uses. A screen that is
 * replaced leaves its cards, hooks and helpers behind, and each is read,
 * restyled and kept passing by whoever comes next (24 Dec 2026: 22 such files,
 * 1,700 lines, found by hand).
 *
 * Run: npx tsx scripts/test/no-unused-files.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/** Used only by tests, on purpose, each with why. */
const KEPT: Record<string, string> = {
  "src/lib/compute/subscription-sharing.ts": "the rules sharing must pass before it is switched on",
  "src/lib/events/candidate.ts": "the shape an event must have before it is imported",
  "src/lib/ai-usage/reading.ts": "the contract usage reports are read by",
  "src/config/deep-links.ts": "the addresses the phone apps may open",
  "src/lib/dispatch-operator-context-format.ts": "prompts already stored carry this heading",
  "src/lib/missions/mission-board.ts": "the Projects filters must pick what this picks",
  "src/lib/missions/run-row.ts": "the wording older runs were recorded with",
  "src/lib/activity-display.ts": "the redaction every activity preview must pass",
};

const ROOTS = ["src", "desktop/src", "scripts", "widget", "packages", "bridge", "home"];
const SKIP = new Set(["node_modules", "dist", ".next", "out"]);
const files: string[] = [];
const walk = (dir: string) => {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) walk(at);
    } else if (/\.(tsx?|mjs|cjs|js)$/.test(e.name)) files.push(at);
  }
};
ROOTS.forEach(walk);
const known = new Set(files);

/** Next opens these by their name. */
const OPENED_BY_NEXT =
  /^src\/app\/(?:.*\/)?(?:page|layout|route|loading|error|global-error|not-found|template|default|icon|apple-icon|opengraph-image|twitter-image|sitemap|robots|manifest)\.tsx?$|^src\/(?:proxy|middleware|instrumentation)[\w-]*\.ts$/;
const SPEC = /(?:from\s*|import\s*\(?\s*|require\(\s*)["'`]([^"'`]+)["'`]/g;

const resolveImport = (from: string, spec: string): string | undefined => {
  const base = spec.startsWith("@/")
    ? `src/${spec.slice(2)}`
    : spec.startsWith(".")
      ? path.join(path.dirname(from), spec)
      : null;
  if (!base) return undefined;
  const bare = base.replace(/\.js$/, "");
  return [bare, `${bare}.ts`, `${bare}.tsx`, `${bare}/index.ts`, `${bare}/index.tsx`].find((c) =>
    known.has(c),
  );
};

const used = new Set<string>();
for (const file of files) {
  if (file.startsWith("scripts/test/")) continue;
  for (const m of readFileSync(file, "utf8").matchAll(SPEC)) {
    const hit = resolveImport(file, m[1]!);
    if (hit) used.add(hit);
  }
}
const unused = files.filter(
  (f) => f.startsWith("src/") && !f.endsWith(".d.ts") && !OPENED_BY_NEXT.test(f) && !used.has(f),
);

assert.deepEqual(
  unused.filter((f) => !(f in KEPT)),
  [],
  "nothing in the product uses these: delete them, with the tests that only cover them",
);
assert.deepEqual(
  Object.keys(KEPT).filter((f) => !unused.includes(f)),
  [],
  "these are used again, or gone: take them off the list",
);
console.log(`no-unused-files: ok (${files.length} files read)`);
