// Words and parts a person sees come from one place, and copies may not grow.
// Each number below may fall, never rise: when it falls, lower it here.
// Run: npx tsx scripts/test/shared-parts-ratchet.ts
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import ts from "typescript";

const files = globSync("src/{app,components,config,hooks}/**/*.{ts,tsx}").filter(
  (f) => !f.startsWith("src/app/api/"),
);
const source = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));

/** Prompts, dated history and names of code paths: nobody reads them as interface text. */
const NOT_INTERFACE =
  /config\/(prompt-library|changelog|telemetry-paths|preview-brief|usage-surfaces|kit-plan|operating-principles|ai-forms|model-registry|project-attrs|project-templates|mcp|fleet-site-copy|loki-suggested-actions|demo)\.ts$/;

/** A dash that joins two sentences. A lone "—" is an empty cell, "“—”" speaks of one. */
function joiningDashes(file: string, text: string): string[] {
  const found: string[] = [];
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node) => {
    const words =
      ts.isStringLiteralLike(node) ||
      ts.isJsxText(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node)
        ? node.text
        : "";
    if (/[\p{L}\p{N}.,)”]\s+—|—\s+[\p{L}“]/u.test(words)) found.push(`${file}: ${words.trim()}`);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

const dashes = [...source].flatMap(([file, text]) =>
  text.includes("—") && !NOT_INTERFACE.test(file) ? joiningDashes(file, text) : [],
);
assert.deepEqual(dashes, [], "write two sentences, a colon or a comma; not a long dash");

const count = (pattern: RegExp, except: RegExp) =>
  [...source].reduce(
    (n, [file, text]) =>
      except.test(file) ? n : n + (text.match(new RegExp(pattern, "g"))?.length ?? 0),
    0,
  );

const RATCHET = [
  {
    what: "meters drawn by hand; use ProgressBar",
    now: count(/style=\{\{ width: `/, /components\/(ui\/progress-bar|terminal\/)/),
    most: 0,
  },
  {
    what: "section titles drawn by hand; use Section or SectionHeading",
    now: count(/className="ui-project-section-title/, /components\/ui\//),
    most: 0,
  },
];
for (const { what, now, most } of RATCHET) {
  assert.ok(now <= most, `${now} (at most ${most}) ${what}`);
  assert.ok(now >= most, `${what}: now ${now}, lower the number here from ${most}`);
}
console.log("shared-parts-ratchet: ok");
