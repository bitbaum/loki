/**
 * Settings › Team and plan (R15): a pass near its end and just after it, and
 * what is left of its AI time.
 *
 * Run: npx tsx scripts/test/settings-team-plan.ts
 */
import assert from "node:assert/strict";
import { aiTimeLeft, passNotice } from "../../src/lib/plan-notice";

const now = Date.parse("2026-12-24T12:00:00Z");
const inDays = (n: number) => new Date(now + n * 86_400_000).toISOString();

const on = (days: number) =>
  passNotice({ plan: "pro", planExpiresAt: inDays(days), passes: [] }, now)?.kind ?? null;
assert.equal(on(10), null);
assert.equal(on(3), "ending");
assert.equal(on(-1), "ended", "before the daily job has moved them to Free");
assert.equal(
  passNotice({ plan: "pro", planExpiresAt: null, passes: [] }, now),
  null,
  "no end date",
);

const free = (days: number[]) =>
  passNotice(
    {
      plan: "free",
      planExpiresAt: null,
      passes: days.map((d) => ({ plan: "personal" as const, expiresAt: inDays(d) })),
    },
    now,
  );
assert.equal(free([]), null, "never had one");
assert.deepEqual(free([-60, -2]), { kind: "ended", plan: "personal", on: inDays(-2) });
assert.equal(free([-60]), null, "long ago is not news");

assert.deepEqual(aiTimeLeft({ limitUsd: 10, remainingUsd: 0 }), { percent: 0, line: "Used up." });
const half = aiTimeLeft({ limitUsd: 10, remainingUsd: 5 });
assert.equal(half.percent, 50);
assert.match(half.line, /^50% left, about \d+ answers\.$/);
assert.match(aiTimeLeft({ limitUsd: 10, remainingUsd: 0.1 }).line, /fewer than 100 answers/);
assert.equal(aiTimeLeft({ limitUsd: 0, remainingUsd: 1 }).percent, 0);

console.log("✓ settings: team and plan");
