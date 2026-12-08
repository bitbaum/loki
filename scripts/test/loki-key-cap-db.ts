/**
 * The monthly cap on Loki's key against a real Postgres
 * (db/queries/loki-key-spend.ts): twenty dispatches reserving at the same
 * instant never overshoot the cap; an operator run's recorded cost replaces its
 * reserve, a tenant's only raises it (C1);
 * a released reservation gives its room back; and (Skif DLE-24 B2) a first
 * heartbeat's few cents never free a reserve, so parallel starts after the
 * first heartbeats are not admitted past the cap.
 *
 * Same rules as token-session-db: TEST_DATABASE_URL, or DATABASE_URL in CI.
 * It moves the clock to a far-future month so real rows never interfere.
 */
const target =
  process.env.TEST_DATABASE_URL ??
  (process.env.CI === "true" ? process.env.DATABASE_URL : undefined);
if (!target) {
  console.log(
    "loki-key-cap-db: SKIP — needs TEST_DATABASE_URL (or CI=true with DATABASE_URL). " +
      "It writes rows, so it never borrows a dev database by default.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main(): Promise<number> {
  const { db } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { lokiKeyReservations, orchestrationRuns, users } = await import("@/db/schema");
  const spend = await import("@/db/queries/loki-key-spend");
  const cfg = await import("@/config/welcome-changes");

  let passed = 0;
  const failures: string[] = [];
  async function check(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failures.push(name);
      console.log(`  ✗ ${name}\n      ${(err as Error).message.split("\n")[0]}`);
    }
  }
  function assert(cond: unknown, msg: string): asserts cond {
    if (!cond) throw new Error(msg);
  }

  // A month no real run lives in.
  const when = new Date(Date.UTC(2091, 4, 15));
  const month = new Date(Date.UTC(2091, 4, 1));
  const [u] = await db
    .insert(users)
    .values({ name: "Cap probe", email: `cap-probe-${Date.now()}@example.test` })
    .returning({ id: users.id });
  const runIds: string[] = [];

  try {
    await check("twenty concurrent reservations never overshoot the cap", async () => {
      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          spend.reserveLokiKeyRun({ userId: u.id, engine: "loki-welcome" }, when),
        ),
      );
      const won = results.filter(Boolean).length;
      const fit = Math.floor(spend.lokiKeyCapUsd() / cfg.LOKI_KEY_RUN_RESERVE_USD + 1e-9);
      assert(won === fit, `${won} reserved, ${fit} fit`);
      const spent = await spend.lokiKeySpentUsdThisMonth(when);
      assert(spent <= spend.lokiKeyCapUsd() + 1e-9, `spent ${spent} over the cap`);
      assert(!spend.fitsUnderCap(spent), "full");
    });

    await check("a released reservation gives its room back", async () => {
      const [one] = await db
        .select({ id: lokiKeyReservations.id })
        .from(lokiKeyReservations)
        .where(eq(lokiKeyReservations.month, month))
        .limit(1);
      await spend.releaseLokiKeyReservation(one.id);
      assert(
        (await spend.reserveLokiKeyRun({ userId: u.id, engine: "loki-plan" }, when)) !== null,
        "room again",
      );
      assert(
        (await spend.reserveLokiKeyRun({ userId: u.id, engine: "loki-plan" }, when)) === null,
        "full again",
      );
    });

    await check(
      "parallel starts after the first heartbeats are not admitted past the cap",
      async () => {
        // Start over in this month: fill it with live runs, each reporting cents.
        await db.delete(lokiKeyReservations).where(eq(lokiKeyReservations.month, month));
        const fit = Math.floor(spend.lokiKeyCapUsd() / cfg.LOKI_KEY_RUN_RESERVE_USD + 1e-9);
        for (let i = 0; i < fit; i++) {
          const r = await spend.reserveLokiKeyRun({ userId: u.id, engine: "loki-welcome" }, when);
          assert(r, `reservation ${i} fits`);
          const [run] = await db
            .insert(orchestrationRuns)
            .values({
              userId: u.id,
              adapter: "claude",
              intent: "custom",
              state: "running",
              projectKey: "cap-probe",
              projectPath: "/tmp/cap-probe",
              startedAt: when,
              payload: { engine: "loki-welcome" } as never,
            })
            .returning({ id: orchestrationRuns.id });
          runIds.push(run.id);
          await spend.attachLokiKeyReservation(r.id, run.id);
          // The first heartbeat: three cents, cumulative, the run still open.
          await db
            .update(orchestrationRuns)
            .set({ costUsd: 0.03, usageDetail: { models: {} } as never })
            .where(eq(orchestrationRuns.id, run.id));
        }
        const results = await Promise.all(
          Array.from({ length: 20 }, () =>
            spend.reserveLokiKeyRun({ userId: u.id, engine: "loki-plan" }, when),
          ),
        );
        assert(results.filter(Boolean).length === 0, `${results.filter(Boolean).length} admitted`);
        const spent = await spend.lokiKeySpentUsdThisMonth(when);
        assert(Math.abs(spent - fit * cfg.LOKI_KEY_RUN_RESERVE_USD) < 1e-6, `spent ${spent}`);
      },
    );

    await check("an open run past its reserve counts its reported cost", async () => {
      await db
        .update(orchestrationRuns)
        .set({ costUsd: 3.5 })
        .where(eq(orchestrationRuns.id, runIds[0]));
      const spent = await spend.lokiKeySpentUsdThisMonth(when);
      const expected = (runIds.length - 1) * cfg.LOKI_KEY_RUN_RESERVE_USD + 3.5;
      assert(Math.abs(spent - expected) < 1e-6, `spent ${spent}, expected ${expected}`);
    });

    await check(
      "finished, final: the operator's cost settles, a tenant's never below the reserve",
      async () => {
        // Finished WITHOUT final usage: still the reserve.
        await db
          .update(orchestrationRuns)
          .set({ costUsd: 0.4, finishedAt: when, state: "idle" })
          .where(eq(orchestrationRuns.id, runIds[0]));
        const before = await spend.lokiKeySpentUsdThisMonth(when);
        assert(
          Math.abs(before - runIds.length * cfg.LOKI_KEY_RUN_RESERVE_USD) < 1e-6,
          `finished, no final: ${before}`,
        );
        await db
          .update(orchestrationRuns)
          .set({ usageDetail: { models: {}, final: true } as never })
          .where(eq(orchestrationRuns.id, runIds[0]));
        // A tenant's final report is self-reported: it never frees the reserve (C1).
        const tenant = await spend.lokiKeySpentUsdThisMonth(when);
        assert(
          Math.abs(tenant - runIds.length * cfg.LOKI_KEY_RUN_RESERVE_USD) < 1e-6,
          `tenant final: ${tenant}`,
        );
        assert(
          (await spend.reserveLokiKeyRun({ userId: u.id, engine: "loki-plan" }, when)) === null,
          "a tiny tenant final admits no further run",
        );
        // The operator's own run settles at its recorded cost.
        const prev = process.env.LOKI_OPERATOR_USER_ID;
        process.env.LOKI_OPERATOR_USER_ID = u.id;
        try {
          const after = await spend.lokiKeySpentUsdThisMonth(when);
          const expected = (runIds.length - 1) * cfg.LOKI_KEY_RUN_RESERVE_USD + 0.4;
          assert(
            Math.abs(after - expected) < 1e-6,
            `operator final: ${after}, expected ${expected}`,
          );
        } finally {
          if (prev === undefined) delete process.env.LOKI_OPERATOR_USER_ID;
          else process.env.LOKI_OPERATOR_USER_ID = prev;
        }
      },
    );
  } finally {
    if (runIds.length)
      await db
        .delete(lokiKeyReservations)
        .where(eq(lokiKeyReservations.month, month))
        .catch(() => {});
    for (const id of runIds)
      await db
        .delete(orchestrationRuns)
        .where(eq(orchestrationRuns.id, id))
        .catch(() => {});
    await db
      .delete(lokiKeyReservations)
      .where(eq(lokiKeyReservations.month, month))
      .catch(() => {});
    await db
      .delete(users)
      .where(eq(users.id, u.id))
      .catch(() => {});
  }

  console.log(`\nloki-key-cap-db: ${passed} passed, ${failures.length} failed`);
  return failures.length ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
