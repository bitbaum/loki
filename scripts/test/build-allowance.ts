/**
 * Builds on Loki's engine are a number, never an open-ended bill: welcome
 * builds first under a cap in francs, then the plan's monthly builds, then
 * the person's own engine. Run: npx tsx scripts/test/build-allowance.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildAllowance,
  isLokiKeyEngine,
  LOKI_KEY_CAP_REACHED_MESSAGE,
  RUN_ENGINE,
} from "../../src/lib/build-engine/allowance";
import { PLAN_LIMITS } from "../../src/lib/plan";
import { LOKI_KEY_MONTHLY_CAP_CHF, WELCOME_BUILDS } from "../../src/config/welcome-changes";

const now = new Date("2026-10-20T10:00:00Z");
const free = { plan: "free" as const, planStatus: null, planExpiresAt: null };
const pro = {
  plan: "pro" as const,
  planStatus: "active" as const,
  planExpiresAt: new Date("2026-11-19"),
};
const base = { welcomeUsed: 0, planUsedThisMonth: 0, capReached: false, now };

// A newcomer: welcome builds, then nothing on Free.
assert.equal(WELCOME_BUILDS, 3);
let a = buildAllowance({ ...base, account: free });
assert.equal(a.engine, RUN_ENGINE.LOKI_WELCOME);
assert.equal(a.welcomeLeft, 3);
a = buildAllowance({ ...base, account: free, welcomeUsed: 3 });
assert.equal(a.engine, null);
assert.match(a.reason!, /welcome builds are used up/);
assert.match(a.reason!, /own sign-in or key/, "the way forward is named");

// ONE cap in francs on everything Loki's key spends (the owner's CHF 10 is
// the total): reached, it stops welcome AND plan builds for everyone.
assert.equal(LOKI_KEY_MONTHLY_CAP_CHF, 10);
a = buildAllowance({ ...base, account: free, capReached: true });
assert.equal(a.engine, null);
assert.equal(a.reason, LOKI_KEY_CAP_REACHED_MESSAGE);
assert.match(a.reason!, /for everyone this month/);
a = buildAllowance({
  ...base,
  account: { plan: "pro", planStatus: "active", planExpiresAt: new Date("2026-11-19") },
  welcomeUsed: 3,
  capReached: true,
});
assert.equal(a.engine, null, "the plan's builds stop at the cap too");
assert.equal(a.reason, LOKI_KEY_CAP_REACHED_MESSAGE);
for (const e of [RUN_ENGINE.LOKI_WELCOME, RUN_ENGINE.LOKI_PLAN, RUN_ENGINE.LOKI_OPERATOR])
  assert.equal(isLokiKeyEngine(e), true, `${e} counts against the cap`);
assert.equal(isLokiKeyEngine(RUN_ENGINE.OWN), false);

// A plan: its builds a month after the welcome ones; past them, its own engine.
assert.equal(PLAN_LIMITS.buildsMonthly.free, 0);
assert.equal(PLAN_LIMITS.buildsMonthly.pro, 40);
a = buildAllowance({ ...base, account: pro, welcomeUsed: 3 });
assert.equal(a.engine, RUN_ENGINE.LOKI_PLAN);
assert.equal(a.planLeft, 40);
a = buildAllowance({ ...base, account: pro, welcomeUsed: 3, planUsedThisMonth: 40 });
assert.equal(a.engine, null);
assert.match(a.reason!, /40 builds on Loki's engine are used up/);
// A lapsed plan has none.
a = buildAllowance({
  ...base,
  account: { ...pro, planExpiresAt: new Date("2026-10-01") },
  welcomeUsed: 3,
});
assert.equal(a.engine, null);
assert.equal(a.planLeft, 0);

// The marker is written at open and counted from, and the pricing copy says the numbers.
assert.match(read("src/lib/inject-core.ts"), /engine: runEngine,/, "every run records its engine");
assert.match(
  read("src/lib/inject-core.ts"),
  /code: "engine-exhausted"/,
  "a refusal, not a silent queue",
);
assert.match(read("src/config/plans.ts"), /builds a month on Loki's engine; no limit on your own/);
assert.match(read("content/whitepaper.md"), /Three welcome builds run on Loki's engine/);

console.log("✓ build allowance: welcome, then the plan, then your own — in numbers");
function read(p: string) {
  return readFileSync(p, "utf8");
}
