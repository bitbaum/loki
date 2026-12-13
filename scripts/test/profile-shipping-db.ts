/**
 * The times a public profile counts, against a real database (redesign PRD
 * 6.9.1, R24): only work that finished successfully, only on the projects
 * named, only this account's.
 *
 * Only against a scratch database it was pointed at on purpose:
 *   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/profile-shipping-db.ts
 */
import assert from "node:assert/strict";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.log(
    "profile-shipping-db: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { ensureFixtureWorld } = await import("../prd-fixture-accounts");
  const { db } = await import("@/db");
  const { and, inArray } = await import("drizzle-orm");
  const { orchestrationRuns } = await import("@/db/schema");
  const { listShippedTimes } = await import("@/db/queries/orchestration-runs");
  const { shippingStats } = await import("@/lib/profile-shipping");

  const world = await ensureFixtureWorld("fixture-password-for-tests");
  const { owner, member } = world.accounts;
  const now = new Date();
  const DAY = 24 * 3_600_000;
  const KEYS = ["shipfix-public", "shipfix-private"];
  const clean = () =>
    db
      .delete(orchestrationRuns)
      .where(
        and(
          inArray(orchestrationRuns.userId, [owner, member]),
          inArray(orchestrationRuns.projectKey, KEYS),
        ),
      );
  await clean();
  try {
    const run = (
      userId: string,
      projectKey: string,
      outcome: "success" | "timeout",
      daysAgo: number,
    ) =>
      db.insert(orchestrationRuns).values({
        userId,
        projectKey,
        projectPath: `/tmp/fixture/${projectKey}`,
        adapter: "claude",
        intent: "custom",
        state: "closed",
        outcome,
        startedAt: new Date(now.getTime() - daysAgo * DAY - 600_000),
        finishedAt: new Date(now.getTime() - daysAgo * DAY),
      });
    await run(owner, "shipfix-public", "success", 2);
    await run(owner, "shipfix-public", "success", 40);
    await run(owner, "shipfix-public", "timeout", 1); // did not ship
    await run(owner, "shipfix-private", "success", 1); // not a public project
    await run(member, "shipfix-public", "success", 1); // someone else's
    await run(owner, "shipfix-public", "success", 100); // before the window

    const since = new Date(now.getTime() - 84 * DAY);
    const times = await listShippedTimes(owner, ["shipfix-public"], since);
    assert.equal(times.length, 2, "only this account's successful work on the named project");
    const stats = shippingStats({ shippedAt: times, now });
    assert.equal(stats.shipped30, 1);
    assert.equal(
      stats.weeks.reduce((n, w) => n + w, 0),
      2,
    );
    // No public project: nothing is read at all.
    assert.deepEqual(await listShippedTimes(owner, [], since), []);
    assert.equal((await listShippedTimes(owner, ["shipfix-private"], since)).length, 1);
  } finally {
    await clean();
  }
  console.log("profile-shipping-db: ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
