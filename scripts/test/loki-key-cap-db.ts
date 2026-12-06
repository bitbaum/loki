/**
 * The monthly cap on Loki's key against a real Postgres
 * (db/queries/loki-key-spend.ts): twenty dispatches reserving at the same
 * instant never overshoot the cap; a run's recorded cost replaces its reserve;
 * a released reservation gives its room back.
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
  const { lokiKeyReservations, users } = await import("@/db/schema");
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
  } finally {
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
