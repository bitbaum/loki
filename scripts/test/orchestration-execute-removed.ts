/**
 * POST /api/orchestration/run/execute is gone (P0 hotfix, 2026-12-06). It ran
 * `openclaw agent --agent main` on the box for ANY signed-in account, and
 * nothing in Loki called it. Pins that neither the route nor the helper only
 * it used comes back, and that nothing references the path.
 *
 * Run: npx tsx scripts/test/orchestration-execute-removed.ts
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

let passed = 0;
const check = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) yield path;
  }
}

console.log("orchestration-execute-removed:");

check("the route file does not exist", () => {
  assert.equal(existsSync("src/app/api/orchestration/run/execute/route.ts"), false);
  assert.equal(existsSync("src/app/api/orchestration/run/execute"), false);
});

check("the helper only it used is gone", () => {
  assert.equal(existsSync("src/lib/orchestration/run-openclaw-execution.ts"), false);
});

check("nothing under src/ references the path or the helper", () => {
  for (const file of files("src")) {
    const text = readFileSync(file, "utf8");
    assert.doesNotMatch(text, /orchestration\/run\/execute/, file);
    assert.doesNotMatch(text, /run-openclaw-execution|executeOpenClawRun/, file);
  }
});

console.log(`\n${passed} passed`);
