// A fixture script writes only to a scratch database on this machine
// (src/lib/prd-build/scratch.ts, redesign PRD 5.3).
// Run: npx tsx scripts/test/prd-scratch.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import { isScratchDatabase } from "@/lib/prd-build/scratch";

assert.equal(isScratchDatabase("postgres://loki@127.0.0.1:54329/loki_scratch"), true);
assert.equal(isScratchDatabase("postgresql://u:p@localhost/scratch"), true);
// A local database that is not named scratch may be someone's real one.
assert.equal(isScratchDatabase("postgres://loki@127.0.0.1:5432/loki"), false);
// Named scratch on another host is not this machine's to fill.
assert.equal(isScratchDatabase("postgres://u:p@db.example.com/loki_scratch"), false);
// The word in the user or the host does not count.
assert.equal(isScratchDatabase("postgres://scratch@127.0.0.1/loki"), false);
assert.equal(isScratchDatabase("postgres://u@scratch.example.com/loki"), false);
assert.equal(isScratchDatabase(""), false);
assert.equal(isScratchDatabase("not a url"), false);
assert.equal(isScratchDatabase("mysql://127.0.0.1/scratch"), false);

// The fixture script checks before it connects, has no built-in password, and
// its people cannot receive mail.
const script = fs.readFileSync("scripts/prd-fixture-accounts.ts", "utf8");
assert.ok(script.indexOf("isScratchDatabase(url)") < script.indexOf('await import("@/db")'));
assert.match(script, /@fixture\.invalid/);
assert.ok(!/FIXTURE_PASSWORD \?\?/.test(script), "no default password");

console.log("prd-scratch: ok");
