// The desktop app is Loki Desktop. Its earlier name was written out in pages,
// release notes, essays and installer files for months after the rename, and
// the owner found it himself (24 Dec 2026). No file a person reads may spell
// it again: not the two words, not the installer prefix.
//
// The earlier name is assembled here so this file does not carry it either.
// Machine names that installed copies depend on (the settings folder, the
// service, the token file, the release tag, `window.fleetRunner`) are a
// different spelling and are not what this looks for.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const WORDS = ["Fleet", "Runner"];
const OLD = new RegExp(`${WORDS[0]}[ -]${WORDS[1]}`);

const ROOTS = [
  "src",
  "content",
  "home",
  "desktop/scripts",
  "desktop/README.md",
  ".github/workflows",
  "CHANGELOG.md",
  "README.md",
  "ROADMAP.md",
  "SECURITY.md",
];
const SKIP_DIRS = new Set(["node_modules", ".next"]);
/** The one place that must keep answering to the earlier installer names. */
const ALLOWED = new Set(["src/lib/desktop-releases.ts"]);

function* walk(path: string): Generator<string> {
  if (!statSync(path).isDirectory()) return void (yield path);
  for (const name of readdirSync(path)) {
    if (!SKIP_DIRS.has(name)) yield* walk(join(path, name));
  }
}

const offenders: string[] = [];
for (const root of ROOTS) {
  for (const file of walk(root)) {
    if (ALLOWED.has(file) || !/\.(ts|tsx|md|mdx|json|css|sh|cjs|mjs|yml)$/.test(file)) continue;
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (OLD.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
  }
}

assert.deepEqual(offenders, [], "the app is Loki Desktop; these lines spell its earlier name");
console.log("✓ desktop-one-name: no page, note or installer spells the earlier name");
