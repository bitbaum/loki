// A test file that stepped aside is counted as skipped, never as passed (R4).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { saidSkipped, usesScratchDatabase } from "./lib/skipped";

for (const line of [
  "run-cancel-db: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  "prd-order-db: SKIP, needs TEST_DATABASE_URL (or CI=true with DATABASE_URL).",
  "account-deletion-db: rules ok; SKIP the database part — needs TEST_DATABASE_URL",
  "↷ skipped: no Chromium on this machine (missing). CI runs it.",
  "session-now-browser: no Chromium here; skipped",
]) {
  assert.equal(saidSkipped(`first line\n${line}\n`), line, line);
}
for (const line of [
  "ok: a paused run is skipped",
  "  ✓ a SKIP entry carries its reason",
  "unit-shards: ok",
  "✓ ↷ is not the first sign: skipped",
]) {
  assert.equal(saidSkipped(line), null, line);
}

// The scratch tests are found by what they do; the guard's own test is not one.
const here = new URL(".", import.meta.url).pathname;
const users = readdirSync(here)
  .filter((f) => f.endsWith(".ts") && f !== "skipped-is-not-passed.ts")
  .filter((f) => usesScratchDatabase(readFileSync(join(here, f), "utf8")));
assert.ok(users.includes("run-cancel-db.ts") && users.includes("sql-dates-db.ts"));
assert.ok(!users.includes("prd-scratch.ts"));

console.log("skipped-is-not-passed: ok");
