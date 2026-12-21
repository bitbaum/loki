/**
 * /api/control/workspace-source returns a repository write token. Only a
 * runner bearer may receive it. A browser cookie is refused.
 *
 * Run: npx tsx scripts/test/workspace-source-runner-only.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync("src/app/api/control/workspace-source/route.ts", "utf8");
const runner = readFileSync("desktop/src/main/workspace-source.ts", "utf8");

assert.match(route, /getBearerUserId\(req\)/, "route reads the runner bearer");
assert.doesNotMatch(route, /getApiUserId\(/, "cookie session is not the caller");
assert.match(route, /status: 403/, "a cookie session is refused");
assert.match(route, /Runner token required/);
assert.match(
  runner,
  /Authorization: `Bearer \$\{token\}`/,
  "the desktop runner still asks with its own bearer",
);

console.log("workspace-source-runner-only: 5 checks");
