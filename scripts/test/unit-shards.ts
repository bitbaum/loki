// The unit suite can be split across machines (scripts/test-unit.ts, UNIT_SHARD):
// the shards must cover every test file exactly once, or a split suite silently
// stops running some tests.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { shardOf } from "./lib/shard";

const here = new URL(".", import.meta.url).pathname;
const all = readdirSync(join(here))
  .filter((f) => f.endsWith(".ts"))
  .sort();
assert.ok(all.length > 100, "the real test directory is read");

for (const n of [1, 2, 3, 4, 5]) {
  const shards = Array.from({ length: n }, (_, k) => shardOf(all, `${k + 1}/${n}`));
  const union = shards.flat().sort();
  assert.deepEqual(union, all, `${n} shards together are every file, once each`);
  assert.equal(new Set(union).size, union.length, `${n} shards do not overlap`);
  const sizes = shards.map((s) => s.length);
  assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${n} shards differ by at most one file`);
  assert.ok(
    sizes.every((x) => x > 0),
    `${n} shards are all non-empty`,
  );
}

// No spec means everything; a bad spec is an error, never "run nothing".
assert.deepEqual(shardOf(all, undefined), all);
assert.deepEqual(shardOf(all, ""), all);
for (const bad of ["0/3", "4/3", "1/0", "x", "1/3/5", "2-3", "-1/3"]) {
  assert.throws(() => shardOf(all, bad), /UNIT_SHARD/, `"${bad}" is refused`);
}
// Small lists still split cleanly.
assert.deepEqual(shardOf(["a", "b", "c", "d"], "1/2"), ["a", "c"]);
assert.deepEqual(shardOf(["a", "b", "c", "d"], "2/2"), ["b", "d"]);
assert.deepEqual(shardOf(["a"], "2/3"), []);

console.log("unit-shards: ok");
