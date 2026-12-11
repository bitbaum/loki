/**
 * The two queries that threw on every call because a Date went raw into a
 * `sql` template (scripts/test/no-raw-date-in-sql.ts says why), run for real:
 * confirming a waitlist entry, and the owner's revenue summary.
 *
 * Only against a scratch database it was pointed at on purpose:
 *   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/sql-dates-db.ts
 */
import assert from "node:assert/strict";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.log(
    "sql-dates-db: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { db } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { waitlistEntries } = await import("@/db/schema");
  const { joinWaitlist, confirmWaitlist, waitlistCounts } = await import("@/db/queries/waitlist");
  const { getRevenueSummary } = await import("@/db/queries/revenue");

  // The waitlist's double opt-in: the link confirms, once, and keeps its first time.
  const email = "sql-dates@fixture.invalid";
  await db.delete(waitlistEntries).where(eq(waitlistEntries.email, email));
  try {
    const joined = await joinWaitlist({ email });
    assert.ok("token" in joined && joined.token, "joining gives the link's token");
    const first = new Date("2026-12-11T08:00:00Z");
    assert.equal(await confirmWaitlist(joined.token, first), true, "the link confirms");
    const [row] = await db
      .select({ confirmedAt: waitlistEntries.confirmedAt })
      .from(waitlistEntries)
      .where(eq(waitlistEntries.email, email));
    assert.equal(row?.confirmedAt?.toISOString(), first.toISOString());
    // Opening the link again keeps the first time.
    assert.equal(await confirmWaitlist(joined.token, new Date("2026-12-12T08:00:00Z")), true);
    const [again] = await db
      .select({ confirmedAt: waitlistEntries.confirmedAt })
      .from(waitlistEntries)
      .where(eq(waitlistEntries.email, email));
    assert.equal(again?.confirmedAt?.toISOString(), first.toISOString());
    assert.equal(await confirmWaitlist("no-such-token"), false);
    // The owner's Business page counts the list: this entry is on it, confirmed, not invited.
    const counts = await waitlistCounts();
    assert.ok(counts.waiting >= 1 && counts.confirmed >= 1, JSON.stringify(counts));
    assert.ok(counts.confirmed <= counts.waiting && counts.invited <= counts.waiting);
  } finally {
    await db.delete(waitlistEntries).where(eq(waitlistEntries.email, email));
  }

  // The owner's revenue summary answers at all.
  const revenue = await getRevenueSummary();
  assert.equal(typeof revenue.mrr, "number");
  assert.equal(typeof revenue.activePaid, "number");
  assert.equal(typeof revenue.granted, "number");

  console.log("sql-dates-db: ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
