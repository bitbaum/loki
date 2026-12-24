/**
 * One way to give a pass, and what it still owes: a month of AI time at once,
 * the rest as it falls due, nothing twice, nothing lost to a vendor that was
 * down, and nothing sold beyond the prepaid balance.
 * Run: npx tsx scripts/test/grant-pass.ts
 */
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
delete process.env.OPENROUTER_MANAGEMENT_KEY;

const ANNA = "11111111-1111-4111-8111-111111111111";
const BEN = "22222222-2222-4222-8222-222222222222";
const DAY = 86_400_000;

async function main() {
  const { passPeriods, periodsDue, giveDueEngineTime, giveOwedEngineTime } =
    await import("@/lib/billing/grant-pass");
  const { grantPlanEngine, planCanBeDelivered, planEngineFunded } =
    await import("@/lib/plan-engine/grant");
  const { openPlanCheckout } = await import("@/lib/plan-reservation");
  const { PRICING_PLANS } = await import("@/config/plans");
  type Step = NonNullable<Parameters<typeof giveDueEngineTime>[3]>;
  type Grant = Parameters<typeof giveDueEngineTime>[0];

  // A year is twelve allowances, a month one, and nothing is ever none.
  assert.deepEqual([365, 360, 90, 45, 30, 28, 7].map(passPeriods), [12, 12, 3, 1, 1, 1, 1]);

  const paid = new Date("2026-12-01T10:00:00Z");
  const at = (days: number) => new Date(paid.getTime() + days * DAY);
  const pass = (over: Partial<Grant> = {}): Grant => ({
    id: "g-anna",
    userId: ANNA,
    externalId: "order-1",
    plan: "pro",
    periodDays: 365,
    expiresAt: at(365),
    amountBtc: "0.001",
    engineWanted: true,
    enginePeriodsGiven: 0,
    createdAt: paid,
    ...over,
  });
  assert.equal(periodsDue(pass(), at(0)), 1);
  assert.equal(periodsDue(pass(), at(29)), 1);
  assert.equal(periodsDue(pass(), at(30)), 2);
  assert.equal(periodsDue(pass(), at(364)), 12, "never a thirteenth");
  assert.equal(periodsDue(pass({ periodDays: 30 }), at(300)), 1);

  // A ledger in memory: what each pass has been given, and who got which key.
  const ledger = new Map<string, number>();
  const keys: Array<{ userId: string; grantId: string }> = [];
  let told = 0;
  let vendor: "up" | "down" = "up";
  const step: Step = {
    claim: async (id, n) => {
      if ((ledger.get(id) ?? 0) !== n - 1) return false;
      ledger.set(id, n);
      return true;
    },
    release: async (id, n) => void ledger.set(id, n - 1),
    give: async (i) => {
      if (vendor === "down") return { ok: false, reason: "vendor", detail: "down" };
      keys.push({ userId: i.userId, grantId: i.grantId });
      return { ok: true, key: "sk-or-x", hash: i.grantId, limitUsd: 15 };
    },
    tell: async () => void told++,
  };
  const sweep = (g: Grant, now: Date) =>
    giveDueEngineTime({ ...g, enginePeriodsGiven: ledger.get(g.id) ?? 0 }, g.expiresAt, now, step);

  // The vendor is down at payment: still owed, the operator told, given next time.
  vendor = "down";
  assert.equal((await sweep(pass(), at(0)))?.ok, false);
  assert.equal(ledger.get("g-anna"), 0);
  assert.equal(told, 1);
  vendor = "up";
  assert.equal((await sweep(pass(), at(1)))?.ok, true);
  assert.equal(await sweep(pass(), at(2)), null, "one a month");
  assert.equal((await sweep(pass(), at(31)))?.ok, true);
  assert.deepEqual(
    keys.map((k) => k.grantId),
    ["order-1", "order-1:2"],
  );

  // Two sweeps at once: the second finds it taken.
  const stale = pass({ enginePeriodsGiven: 2 });
  await giveDueEngineTime(stale, stale.expiresAt, at(61), step);
  assert.equal(await giveDueEngineTime(stale, stale.expiresAt, at(61), step), null);
  assert.equal(keys.length, 3);

  // Another account's pass is its own; a grant that asked for none gets none.
  await sweep(pass({ id: "g-ben", userId: BEN, externalId: "order-2" }), at(0));
  assert.deepEqual(keys.at(-1), { userId: BEN, grantId: "order-2" });
  assert.equal(ledger.get("g-anna"), 3);
  assert.equal(await sweep(pass({ id: "g-gift", engineWanted: false }), at(0)), null);

  // By hand, a failure is said in the form and not a second time as an alert.
  vendor = "down";
  await sweep(pass({ id: "g-hand", externalId: "manual:1" }), at(0));
  assert.equal(told, 1);

  // No key is made that the prepaid balance does not cover.
  const refused = await grantPlanEngine(
    { userId: ANNA, plan: "pro", grantId: "g", expiresAt: at(30) },
    { funded: async () => false, create: async () => assert.fail("nothing may be created") },
  );
  assert.ok(!refused.ok && refused.reason === "underfunded");

  // The balance counts what was already sold; an unreadable one is a no.
  process.env.OPENROUTER_MANAGEMENT_KEY = "test-management";
  let credits: unknown = { data: { total_credits: 50, total_usage: 10 } };
  globalThis.fetch = (async (url: string | URL | Request) =>
    Response.json(
      String(url).endsWith("/credits")
        ? credits
        : { data: [{ name: "loki-plan:x:1", limit_remaining: 30 }] },
    )) as typeof fetch;
  assert.equal(await planEngineFunded(10), true);
  assert.equal(await planEngineFunded(10.01), false);
  credits = { error: { message: "no" } };
  assert.equal(await planEngineFunded(1), false);
  assert.equal(await planCanBeDelivered("pro"), false);
  assert.equal(await planCanBeDelivered("free"), true);

  // With nothing to make keys with, nothing is sold and the sweep does nothing.
  delete process.env.OPENROUTER_MANAGEMENT_KEY;
  assert.equal(await planCanBeDelivered("personal"), false);
  assert.equal(await giveOwedEngineTime(), 0);

  // Payments closed: reserved, and nobody is asked. Open: sold only when deliverable.
  const pro = PRICING_PLANS.find((p) => p.key === "pro")!;
  delete process.env.LOKI_PAYMENTS_OPEN;
  assert.deepEqual(await openPlanCheckout(pro, async () => assert.fail("not asked")), {
    kind: "reserve",
  });
  process.env.LOKI_PAYMENTS_OPEN = "1";
  process.env.ORANGECAT_PAY_URL_PRO = "https://example.com/pass";
  assert.equal((await openPlanCheckout(pro, async () => true)).kind, "pay");
  assert.equal((await openPlanCheckout(pro, async () => false)).kind, "reserve");

  console.log("✓ grant-pass");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
