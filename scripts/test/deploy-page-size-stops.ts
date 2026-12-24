/**
 * A page that grew past its size stops the release on every path (PRD
 * compute-continuity R929): on the pull request, in GitHub's build before it is
 * published, and in the deploy script when it builds by itself.
 *
 * Run: npx tsx scripts/test/deploy-page-size-stops.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file: string) => readFileSync(file, "utf8");
const inOrder = (text: string, ...parts: string[]) => {
  let at = -1;
  for (const part of parts) {
    const next = text.indexOf(part, at + 1);
    assert.ok(next > at, `"${part}" is missing, or comes too early`);
    at = next;
  }
};
const CHECK = "pnpm run check:js-budget";

inOrder(read(".github/workflows/ci.yml"), CHECK, "needs: [check, unit, budget]", "exit 1");
inOrder(
  read(".github/workflows/deploy.yml"),
  "wait-for-main-ci.sh",
  "pnpm run build",
  CHECK,
  "gh release create",
);
const ship = read("scripts/deploy-hetzner.sh");
inOrder(ship, "pnpm run build)", `if ! (cd "$PROJECT_DIR" && ${CHECK})`, "exit 1", "rsync to box");
console.log("deploy-page-size-stops: ok");
