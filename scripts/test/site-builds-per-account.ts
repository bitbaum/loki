/**
 * The day's site builds are shared: one account cannot use up everyone's.
 * Run: npx tsx scripts/test/site-builds-per-account.ts
 */
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";

const OPERATOR = "00000000-0000-4000-8000-0000000000aa";
const ANNA = "11111111-1111-4111-8111-111111111111";
const BEN = "22222222-2222-4222-8222-222222222222";
process.env.LOKI_OPERATOR_USER_ID = OPERATOR;

async function main() {
  const { dayRefusal } = await import("@/lib/sites/first-site");
  const { FIRST_SITE } = await import("@/config/first-site");
  const built: Record<string, number> = {};
  const count = async (_since: Date, userId?: string) =>
    userId === undefined ? Object.values(built).reduce((a, b) => a + b, 0) : (built[userId] ?? 0);

  // A first site and every change it includes fit in one day.
  assert.ok(FIRST_SITE.buildsPerAccountPerDay >= 1 + FIRST_SITE.changesPerSite);
  built[ANNA] = FIRST_SITE.buildsPerAccountPerDay - 1;
  assert.equal(await dayRefusal(ANNA, count), null);
  built[ANNA] += 1;
  assert.equal((await dayRefusal(ANNA, count))?.code, "account-day-limit");
  assert.equal(await dayRefusal(BEN, count), null, "Ben still has a place");
  built[OPERATOR] = FIRST_SITE.buildsPerAccountPerDay;
  assert.equal(await dayRefusal(OPERATOR, count), null);

  // The ceiling over everyone still holds.
  built.others = FIRST_SITE.buildsPerDay;
  assert.equal((await dayRefusal(BEN, count))?.code, "day-limit");

  console.log("✓ site-builds-per-account");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
