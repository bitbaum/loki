/**
 * ONE global monthly cap on Loki's own key (config/welcome-changes.ts
 * LOKI_KEY_MONTHLY_CAP_CHF), across plan builds and the operator's runs,
 * held by reservation (db/queries/loki-key-spend.ts):
 *
 * - the arithmetic: a run starts only if spent + its reserve fits;
 * - the reservation: under a transaction-scoped advisory lock, refused when it
 *   does not fit, nothing inserted (the real-Postgres race is in
 *   loki-key-cap-db.ts);
 * - the resolver: operator on Loki's key under the cap and on their own engine
 *   at it; a subscriber on their plan key, capped; anyone who does not pay on
 *   free models only; the demo tenant never;
 * - the dispatch reserves before the run opens, attaches or releases after,
 *   and a lost race falls back (operator) or refuses (anyone else);
 * - the box writes Loki's key for the operator's runs only.
 *
 * Run: npx tsx scripts/test/loki-key-cap.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDbState, installFakeDb, type FakeDbState } from "./lib/fake-db";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
delete process.env.DATABASE_POOL_URL;

const OPERATOR = "0b3c3a52-9a7e-4a0e-9c55-1d8f2f1a0001";
const TENANT = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log("loki-key-cap:");

async function main() {
  process.env.LOKI_OPERATOR_USER_ID = OPERATOR;
  const spend = await import("@/db/queries/loki-key-spend");
  const cfg = await import("@/config/welcome-changes");
  const { RUN_ENGINE } = await import("@/lib/build-engine/allowance");
  const { db } = await import("@/db");
  let state: FakeDbState = fakeDbState();
  const fresh = (over: Partial<FakeDbState> = {}) => {
    state = fakeDbState(over);
    installFakeDb(db, state);
    return state;
  };

  const capUsd = cfg.LOKI_KEY_MONTHLY_CAP_CHF / cfg.CHF_PER_USD;

  await check("CHF 8 on the key, CHF 1 per USD, a reserve per run, and the arithmetic", () => {
    assert.equal(cfg.LOKI_KEY_MONTHLY_CAP_CHF, 8);
    assert.equal(cfg.CHF_PER_USD, 1.0);
    assert.equal(spend.lokiKeyCapUsd(), capUsd);
    assert.ok(cfg.LOKI_KEY_RUN_RESERVE_USD > 0);
    assert.equal(spend.fitsUnderCap(0), true);
    assert.equal(spend.fitsUnderCap(capUsd - cfg.LOKI_KEY_RUN_RESERVE_USD), true, "exactly fits");
    assert.equal(spend.fitsUnderCap(capUsd - cfg.LOKI_KEY_RUN_RESERVE_USD + 0.01), false);
    assert.equal(spend.fitsUnderCap(capUsd), false);
  });

  await check(
    "spent = each reservation's counted amount + unreserved Loki-engine runs",
    async () => {
      fresh({ selectRows: (n) => (n === 0 ? [{ usd: 3.5 }] : [{ usd: 1.25 }]) });
      assert.equal(await spend.lokiKeySpentUsdThisMonth(new Date("2026-12-10T00:00:00Z")), 4.75);
      const src = readFileSync("src/db/queries/loki-key-spend.ts", "utf8");
      assert.match(
        src,
        /greatest\(coalesce\(\$\{orchestrationRuns\.costUsd\}, 0\), \$\{lokiKeyReservations\.reservedUsd\}\)/,
      );
      assert.match(src, /\$\{orchestrationRuns\.finishedAt\} is not null/);
      assert.match(src, /\$\{orchestrationRuns\.usageDetail\}->>'final' = 'true'/);
      assert.ok(
        !/sum\(coalesce\(\$\{orchestrationRuns\.costUsd\}, \$\{lokiKeyReservations/.test(src),
        "a first heartbeat's cents must never replace the reserve (Skif B2)",
      );
      assert.match(
        src,
        /inArray\(sql`\$\{orchestrationRuns\.payload\}->>'engine'`, \[\.\.\.LOKI_KEY_ENGINES\]\)/,
      );
    },
  );

  await check("counted: an open run never counts below its reserve (Skif B2)", () => {
    const R = cfg.LOKI_KEY_RUN_RESERVE_USD;
    const base = { reservedUsd: R, unpriced: false, operator: true };
    // First heartbeat, a few cents in: still the full reserve.
    assert.equal(
      spend.countedReservationUsd({ ...base, costUsd: 0.03, finished: false, final: false }),
      R,
    );
    // Not reported yet.
    assert.equal(
      spend.countedReservationUsd({ ...base, costUsd: null, finished: false, final: false }),
      R,
    );
    // Grew past the reserve while open: the reported cost.
    assert.equal(
      spend.countedReservationUsd({ ...base, costUsd: 3.4, finished: false, final: false }),
      3.4,
    );
    // Finished but the final usage is not in: still at least the reserve.
    assert.equal(
      spend.countedReservationUsd({ ...base, costUsd: 0.4, finished: true, final: false }),
      R,
    );
    // Finished, final, priced: the recorded cost.
    assert.equal(
      spend.countedReservationUsd({ ...base, costUsd: 0.4, finished: true, final: true }),
      0.4,
    );
    // Final but a model had no price: the number is too low to trust.
    assert.equal(
      spend.countedReservationUsd({
        reservedUsd: R,
        unpriced: true,
        operator: true,
        costUsd: 0.4,
        finished: true,
        final: true,
      }),
      R,
    );
  });

  await check("counted: a tenant's run never settles below its reserve (Skif C1)", () => {
    const R = cfg.LOKI_KEY_RUN_RESERVE_USD;
    const tenant = { reservedUsd: R, unpriced: false, operator: false };
    // A tiny final report frees nothing.
    assert.equal(
      spend.countedReservationUsd({ ...tenant, costUsd: 0.01, finished: true, final: true }),
      R,
    );
    // A real one past the reserve counts in full.
    assert.equal(
      spend.countedReservationUsd({ ...tenant, costUsd: 3.4, finished: true, final: true }),
      3.4,
    );
  });

  await check("SQL: only the operator's reservation settles at the recorded cost (C1)", () => {
    const src = readFileSync("src/db/queries/loki-key-spend.ts", "utf8");
    assert.match(
      src,
      /when \$\{lokiKeyReservations\.userId\}::text = \$\{operatorId\}\s+and \$\{orchestrationRuns\.finishedAt\} is not null/,
    );
  });

  await check("reserve: locked, refused when it does not fit, nothing inserted", async () => {
    fresh({ selectRows: (n) => (n === 0 ? [{ usd: capUsd - 0.5 }] : [{ usd: 0 }]) });
    assert.equal(
      await spend.reserveLokiKeyRun({ userId: TENANT, engine: RUN_ENGINE.LOKI_WELCOME }),
      null,
    );
    const ops = state.calls.map((c) => c.op);
    assert.deepEqual(ops.slice(0, 2), ["transaction", "execute"], "the lock comes first");
    assert.ok(!state.calls.some((c) => c.op === "insert"));
  });

  await check("reserve: fits, so the reserve is inserted for this month", async () => {
    fresh({ selectRows: () => [{ usd: 0 }], insertRows: [{ id: "r1" }] });
    assert.deepEqual(
      await spend.reserveLokiKeyRun(
        { userId: TENANT, engine: RUN_ENGINE.LOKI_PLAN },
        new Date("2026-12-10T00:00:00Z"),
      ),
      { id: "r1" },
    );
    const values = state.calls.find((c) => c.op === "insert")?.values as {
      reservedUsd: number;
      month: Date;
      engine: string;
    };
    assert.equal(values.reservedUsd, cfg.LOKI_KEY_RUN_RESERVE_USD);
    assert.equal(values.month.toISOString(), "2026-12-01T00:00:00.000Z");
    assert.equal(values.engine, "loki-plan");
    const src = readFileSync("src/db/queries/loki-key-spend.ts", "utf8");
    assert.match(src, /pg_advisory_xact_lock\(hashtext\(\$\{LOKI_KEY_LOCK\}\)\)/);
  });

  // ── The resolver ───────────────────────────────────────────────────────
  const { resolveRunEngine } = await import("@/lib/build-engine/resolve");
  const user = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    buildEngine: "loki",
    emailVerified: new Date("2026-10-01"),
    plan: "free",
    planStatus: null,
    planExpiresAt: null,
    ...over,
  });
  const world = (id: string, spentUsd: number, over: Record<string, unknown> = {}) =>
    fresh({
      findFirst: { users: user(id, over) },
      // spend: reserved, unreserved; then welcome count, plan count
      selectRows: (n) => (n === 0 ? [{ usd: spentUsd }] : n === 1 ? [{ usd: 0 }] : [{ n: 0 }]),
    });

  await check("operator under the cap: Loki's key (its own engine marker)", async () => {
    world(OPERATOR, 0);
    const r = await resolveRunEngine(OPERATOR);
    assert.ok(r.ok && r.engine === RUN_ENGINE.LOKI_OPERATOR);
  });
  await check(
    "operator at the cap: falls back to their own engine, never a hard stop",
    async () => {
      world(OPERATOR, capUsd);
      const r = await resolveRunEngine(OPERATOR);
      assert.ok(r.ok && r.choice === "loki" && r.engine === RUN_ENGINE.OWN && "fellBackToOwn" in r);
    },
  );
  const ready = { state: "ready" as const, models: ["a/b:free"] };
  const deps = (over: { free?: "none"; planKey?: boolean } = {}) => ({
    free: async () => (over.free ? { state: over.free, why: "test" } : ready),
    hasPlanKey: async () => over.planKey ?? false,
  });
  const paying = {
    plan: "pro",
    planStatus: "active",
    planExpiresAt: new Date(Date.now() + 864e5),
  };
  await check("not paying: free models under the cap and at it, never Loki's key", async () => {
    for (const spent of [0, capUsd]) {
      world(TENANT, spent);
      const r = await resolveRunEngine(TENANT, new Date(), deps());
      assert.ok(r.ok && r.engine === RUN_ENGINE.FREE_WELCOME);
    }
  });
  await check(
    "an address nobody confirmed: no welcome build; an OrangeCat sign-in counts",
    async () => {
      world(TENANT, 0, { emailVerified: null });
      let r = await resolveRunEngine(TENANT, new Date(), deps());
      assert.ok(!r.ok);
      assert.match(r.message, /Confirm your email/);
      world(TENANT, 0, { emailVerified: null, orangecatActorId: TENANT });
      r = await resolveRunEngine(TENANT, new Date(), deps());
      assert.ok(r.ok && r.engine === RUN_ENGINE.FREE_WELCOME);
    },
  );
  await check("not paying and no free model: refused, the way forward named", async () => {
    world(TENANT, 0);
    const r = await resolveRunEngine(TENANT, new Date(), deps({ free: "none" }));
    assert.ok(!r.ok);
    assert.match(r.message, /free models or your own key/);
  });
  await check("a subscriber: plan builds on their own plan key, stopped at the cap", async () => {
    world(TENANT, 0, paying);
    let r = await resolveRunEngine(TENANT, new Date(), deps({ free: "none", planKey: true }));
    assert.ok(r.ok && r.engine === RUN_ENGINE.LOKI_PLAN);
    world(TENANT, capUsd, paying);
    r = await resolveRunEngine(TENANT, new Date(), deps({ free: "none", planKey: true }));
    assert.ok(!r.ok, "the cap holds for subscribers");
    world(TENANT, 0, paying);
    r = await resolveRunEngine(TENANT, new Date(), deps({ free: "none" }));
    assert.ok(!r.ok, "no plan key: never Loki's instead");
  });
  await check("the demo tenant: never Loki's key", async () => {
    const src = readFileSync("src/lib/build-engine/resolve.ts", "utf8");
    assert.match(src, /if \(await isDemoUserId\(userId\)\) \{[\s\S]*?ok: false/);
  });
  await check("own engine: nothing counted", async () => {
    world(TENANT, capUsd, { buildEngine: "own" });
    const r = await resolveRunEngine(TENANT);
    assert.ok(r.ok && r.choice === "own");
  });

  // ── The dispatch and the box ───────────────────────────────────────────
  await check(
    "dispatch: reserve before the run opens; lost race → operator own engine, else 409",
    () => {
      const src = readFileSync("src/lib/inject-core.ts", "utf8");
      const reserve = src.indexOf("await reserveLokiKeyRun({ userId, engine: runEngine! })");
      const open = src.indexOf(
        "runId = await openTrackedRun(params, userId, {\n      engine: runEngine,",
      );
      assert.ok(reserve > 0 && open > reserve, "reserved first, the run opened after");
      assert.match(src, /else if \(isOperatorId\(userId\)\) runEngine = RUN_ENGINE\.OWN;/);
      assert.match(src, /error: LOKI_KEY_CAP_REACHED_MESSAGE, code: "engine-exhausted"/);
      assert.match(src, /if \(runId\) await attachLokiKeyReservation\(reservationId, runId\)/);
      assert.match(src, /else await releaseLokiKeyReservation\(reservationId\)/);
    },
  );
  await check("box: the unit's keys come from the one rule (unit-env), nowhere else", () => {
    const src = readFileSync("scripts/write-tenant-engines.ts", "utf8");
    assert.match(
      src,
      /unitEngineEnv\(\{\s*userId: t\.id,\s*engine: engine\.engine,\s*planKey,\s*lokiKey,\s*free,?\s*\}\)/,
    );
    assert.equal(src.match(/\blokiKey\b/g)?.length, 2, "read once, handed to unitEngineEnv once");
  });

  console.log(`\nloki-key-cap: ${passed} passed`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
