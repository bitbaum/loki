/**
 * Loki's chat knows Loki's own plans. On 2026-12-08, asked to announce the
 * paid plans, it said it found no plan tiers or prices: the pricing page and
 * the chat read different sources.
 * Run: npx tsx scripts/test/loki-plans-directive.ts
 */
import assert from "node:assert/strict";
import { asksAboutLokiPlans, lokiPlansDirective } from "@/lib/agent/loki-plans-directive";
import { PRICING_PLANS } from "@/config/plans";

assert.ok(
  asksAboutLokiPlans(
    "Write a three-sentence announcement, for OrangeCat users, that Loki now has paid plans with engine time included",
  ),
);
assert.ok(asksAboutLokiPlans("How much does Pro cost?"));
assert.ok(!asksAboutLokiPlans("What needs my attention today?"));
assert.ok(!asksAboutLokiPlans("Fix the login bug on heidi"));

const closed = lokiPlansDirective(false);
for (const p of PRICING_PLANS) {
  assert.ok(
    closed.answer.some((line) => line.startsWith(`${p.name}:`)),
    `${p.name} is in the answer`,
  );
}
const pro = closed.answer.find((l) => l.startsWith("Pro:"))!;
assert.match(pro, /CHF 40 a month/);
assert.match(pro, /\$15 of frontier engine time/);
assert.ok(
  closed.answer.some((l) => /Checkout is not open yet/.test(l)),
  "says checkout is closed",
);
assert.ok(
  lokiPlansDirective(true).answer.some((l) => /Checkout is open/.test(l)),
  "and open when it is",
);

console.log("✓ loki plans directive");
