// CI runs the unit tests in their own job (three shards) and everything else in
// the check job (`verify:no-unit`). The split must stay exactly "verify minus the
// unit tests", or a step added to `verify` would silently stop running in CI.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts as Record<string, string>;
const steps = (cmd: string) => cmd.split(" && ").map((x) => x.trim());
const verify = steps(scripts.verify!);
const noUnit = steps(scripts["verify:no-unit"]!);

assert.ok(verify.includes("pnpm run test:unit"), "verify still runs the unit tests");
assert.ok(!noUnit.includes("pnpm run test:unit"), "verify:no-unit does not");
assert.deepEqual(
  noUnit,
  verify.filter((x) => x !== "pnpm run test:unit"),
  "verify:no-unit is verify minus the unit tests, same steps, same order",
);

const ci = readFileSync(".github/workflows/ci.yml", "utf8");
assert.match(ci, /pnpm run verify:no-unit/, "the check job runs verify:no-unit on a pull request");
assert.match(ci, /UNIT_SHARD: \$\{\{ matrix\.shard \}\}/, "the unit job runs one shard each");
const shards = [...ci.matchAll(/shard: \[([^\]]+)\]/g)][0]?.[1]?.match(/"(\d+)\/(\d+)"/g) ?? [];
assert.ok(shards.length >= 2, "the unit job has a matrix of shards");
const n = Number(shards[0]!.replace(/"/g, "").split("/")[1]);
assert.equal(shards.length, n, `the matrix lists every one of the ${n} shards`);
assert.deepEqual(
  shards.map((x) => Number(x.replace(/"/g, "").split("/")[0])).sort(),
  Array.from({ length: n }, (_, k) => k + 1),
  "the shards are 1..n, each once, so no file is left unrun",
);
assert.match(
  ci,
  /needs: \[check, unit, budget\]/,
  "the verdict waits for the check job, the unit job and the page-size job",
);
assert.match(
  ci,
  /if: always\(\) && github\.event_name == 'pull_request'/,
  "the verdict is written even when a job failed",
);
assert.match(
  ci,
  /if \[ "\$state" != success \]; then[\s\S]*?exit 1/,
  "the gate job itself fails when a needed job did not succeed",
);

console.log("verify-split: ok");
