/**
 * What an account may build without its own AI tool, in numbers: a
 * subscriber's monthly builds under the cap in francs, then welcome builds on
 * free models, then the person's own engine. Run: npx tsx scripts/test/build-allowance.ts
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
import {
  LOKI_KEY_MONTHLY_CAP_CHF,
  WELCOME_BUILDS,
  WELCOME_BUILDS_RULE,
} from "../../src/config/welcome-changes";
import { PRICING_COMPARISON, PRICING_FAQ, PRICING_PLANS } from "../../src/config/plans";

const now = new Date("2026-10-20T10:00:00Z");
const free = { plan: "free" as const, planStatus: null, planExpiresAt: null };
const pro = {
  plan: "pro" as const,
  planStatus: "active" as const,
  planExpiresAt: new Date("2026-11-19"),
};
const base = {
  welcomeUsed: 0,
  planUsedThisMonth: 0,
  capReached: false,
  free: "ready" as const,
  planKey: true,
  confirmed: true,
  now,
};

// A newcomer: welcome builds on free models, then nothing on Free.
assert.equal(WELCOME_BUILDS, 3);
let a = buildAllowance({ ...base, account: free });
assert.equal(a.engine, RUN_ENGINE.FREE_WELCOME);
assert.equal(a.welcomeLeft, 3);
a = buildAllowance({ ...base, account: free, welcomeUsed: 3 });
assert.equal(a.engine, null);
assert.match(a.reason!, /welcome builds are used up/);
assert.match(a.reason!, /own sign-in or key/, "the way forward is named");

// Nobody answers for the address yet: no welcome build, and the reason says
// what to do. A subscriber's own builds do not wait for it.
a = buildAllowance({ ...base, account: free, confirmed: false });
assert.equal(a.engine, null);
assert.match(a.reason!, /Confirm your email address first/);
assert.match(a.reason!, /own sign-in or key/);
a = buildAllowance({ ...base, account: pro, confirmed: false });
assert.equal(a.engine, RUN_ENGINE.LOKI_PLAN);

// No free model: refused, never moved to a key that pays.
for (const state of ["none", "unknown"] as const) {
  a = buildAllowance({ ...base, account: free, free: state });
  assert.equal(a.engine, null, `${state}: nothing starts`);
  assert.match(a.reason!, /own sign-in or key/);
}

// Whatever the inputs, an account that is not a live subscriber never gets a
// paid engine (CHF 0 for people who do not pay, 23 Dec 2026).
const notSubscribers = [
  free,
  { ...pro, planStatus: null },
  { ...pro, planStatus: "canceled" as const },
  { ...pro, planStatus: "past_due" as const },
  { ...pro, planExpiresAt: new Date("2026-10-01") },
];
for (const account of notSubscribers)
  for (const state of ["ready", "none", "unknown"] as const)
    for (const planKey of [true, false])
      for (const capReached of [true, false])
        for (const welcomeUsed of [0, 3]) {
          const { engine } = buildAllowance({
            ...base,
            account,
            free: state,
            planKey,
            capReached,
            welcomeUsed,
          });
          assert.equal(isLokiKeyEngine(engine), false, `${account.plan} ${account.planStatus}`);
        }

// The cap in francs is on what COSTS money: it stops plan builds for everyone,
// and does not touch welcome builds, which cannot spend.
assert.equal(LOKI_KEY_MONTHLY_CAP_CHF, 8);
a = buildAllowance({ ...base, account: free, capReached: true });
assert.equal(a.engine, RUN_ENGINE.FREE_WELCOME);
a = buildAllowance({ ...base, account: pro, welcomeUsed: 3, capReached: true });
assert.equal(a.engine, null, "the plan's builds stop at the cap");
assert.equal(a.reason, LOKI_KEY_CAP_REACHED_MESSAGE);
assert.match(a.reason!, /for everyone this month/);
assert.equal(isLokiKeyEngine(RUN_ENGINE.FREE_WELCOME), false, "a free build spends nothing");
for (const e of [RUN_ENGINE.LOKI_WELCOME, RUN_ENGINE.LOKI_PLAN, RUN_ENGINE.LOKI_OPERATOR])
  assert.equal(isLokiKeyEngine(e), true, `${e} counts against the cap`);
assert.equal(isLokiKeyEngine(RUN_ENGINE.OWN), false);

// A plan: its builds a month first, on its own capped key; past them, the
// welcome builds that are left, then the person's own engine.
assert.equal(PLAN_LIMITS.buildsMonthly.free, 0);
assert.equal(PLAN_LIMITS.buildsMonthly.pro, 40);
a = buildAllowance({ ...base, account: pro });
assert.equal(a.engine, RUN_ENGINE.LOKI_PLAN);
assert.equal(a.planLeft, 40);
a = buildAllowance({ ...base, account: pro, welcomeUsed: 3, planUsedThisMonth: 40 });
assert.equal(a.engine, null);
assert.match(a.reason!, /40 builds on Loki's AI are used up/);
// A plan with no capped key of its own (a hand-granted plan brings no money
// in) never falls back to Loki's.
a = buildAllowance({ ...base, account: pro, welcomeUsed: 3, planKey: false });
assert.equal(a.engine, null);
assert.match(a.reason!, /no AI time for builds/);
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
assert.match(read("src/config/plans.ts"), /builds a month on Loki's AI; no limit on your own/);

// The copy says what the code does, everywhere it is said.
const paper = read("content/whitepaper.md");
assert.match(paper, /Welcome builds use free models or your own key/);
assert.match(paper, /never run on Loki's paid AI/);
const freeTier = PRICING_PLANS.find((p) => p.key === "free")!;
assert.ok(freeTier.highlights.some((h) => /3 welcome builds on free models/.test(h)));
assert.ok(PRICING_FAQ.some((f) => f.a.startsWith(WELCOME_BUILDS_RULE)));
const builds = PRICING_COMPARISON.find((r) => r.label === "Builds on Loki's AI")!;
assert.match(builds.values.free, /^None; 3 welcome builds on free models$/);
assert.match(read("src/components/auth/AccountKitAuth.tsx"), /\{WELCOME_BUILDS_RULE\}/, "sign-up");
for (const text of [paper, JSON.stringify([PRICING_PLANS, PRICING_FAQ, PRICING_COMPARISON])])
  assert.doesNotMatch(text, /welcome builds (run )?on Loki's AI/i);

console.log("✓ build allowance: the plan, then free models, then your own; nothing paid for free");
function read(p: string) {
  return readFileSync(p, "utf8");
}
