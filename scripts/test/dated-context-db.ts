/**
 * Dated context against a real database (redesign PRD R21.1): the packet an
 * AI tool receives shows a date on every profile line, fields from June are
 * marked "may be stale", and "Still true" gives a field its review date
 * without changing its text or when it was changed.
 *
 * Only against a scratch database it was pointed at on purpose:
 *   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/dated-context-db.ts
 */
import assert from "node:assert/strict";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.log(
    "dated-context-db: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { ensureFixtureWorld } = await import("../prd-fixture-accounts");
  const { db } = await import("@/db");
  const { and, eq } = await import("drizzle-orm");
  const { attributes } = await import("@/db/schema");
  const { getProjectDossier, renderProjectDossierForAgent } =
    await import("@/db/queries/project-dossier");
  const { markEntityAttributeReviewed } = await import("@/db/queries/utils");

  const world = await ensureFixtureWorld("fixture-password-for-tests");
  const owner = world.accounts.owner;
  const project = world.ownerProjectId;
  await db.delete(attributes).where(eq(attributes.entityId, project));
  const june = new Date("2026-06-27T12:02:00Z");
  const fresh = new Date(Date.now() - 3_600_000);
  const field = (key: string, value: string, at: Date) =>
    db.insert(attributes).values({
      userId: owner,
      entityId: project,
      key,
      value,
      source: "loki-ui",
      createdAt: at,
      updatedAt: at,
    });
  await field("mission", "Help a person build and change software with AI tools.", june);
  await field("stack", "Next.js, Postgres, Drizzle", june);
  await field("next_step", "Finish the redesign.", fresh);

  const packet = async () => {
    const dossier = await getProjectDossier(owner, project);
    assert.ok(dossier, "the owner can read the project");
    return renderProjectDossierForAgent(dossier!);
  };

  const before = await packet();
  const profile = before
    .slice(before.indexOf("## Profile"))
    .split("\n## ")[0]!
    .split("\n")
    .filter((l) => l.startsWith("- "));
  assert.ok(profile.length >= 3, `the profile has its lines (${profile.length})`);
  // Every line that comes from a stored field shows its date.
  const stored = profile.filter((l) => /Mission|Stack|Next owner step/i.test(l));
  assert.equal(stored.length, 3);
  for (const line of stored) assert.match(line, /\(changed \d{1,2} \w{3} \d{4}, \d\d:\d\d/, line);
  // The June fields are marked; the fresh one is not.
  assert.match(
    stored.find((l) => /Mission/i.test(l))!,
    /changed 27 Jun 2026, 14:02; may be stale\)$/,
  );
  assert.match(
    stored.find((l) => /Stack/i.test(l))!,
    /may be stale\)$/,
  );
  assert.doesNotMatch(
    stored.find((l) => /Next owner step/i.test(l))!,
    /may be stale/,
  );
  // The reader is told what the marks mean, once.
  assert.match(before, /follow the newer source/);

  // "Still true": one field gets a review date; its text and changed date stay.
  const reviewedAt = await markEntityAttributeReviewed(owner, project, "mission");
  assert.ok(reviewedAt);
  const [row] = await db
    .select()
    .from(attributes)
    .where(and(eq(attributes.entityId, project), eq(attributes.key, "mission")));
  assert.equal(row!.value, "Help a person build and change software with AI tools.");
  assert.equal(row!.updatedAt.toISOString(), june.toISOString(), "the changed date is untouched");
  assert.equal(row!.reviewedAt?.toISOString(), reviewedAt!.toISOString());

  const after = await packet();
  const mission = after.split("\n").find((l) => /^- Mission/i.test(l))!;
  assert.match(mission, /changed 27 Jun 2026, 14:02; reviewed \d{1,2} \w{3} \d{4}, \d\d:\d\d\)$/);
  assert.doesNotMatch(mission, /may be stale/);
  // The other June field is still marked.
  assert.match(
    after.split("\n").find((l) => /^- Stack/i.test(l))!,
    /may be stale/,
  );

  // The dates are on the clock of the person it is for (R21.1).
  const { upsertUserPreferences } = await import("@/db/queries/user-preferences");
  await upsertUserPreferences(owner, { homeTimezone: "America/New_York" });
  assert.match(await packet(), /changed 27 Jun 2026, 08:02/);
  await upsertUserPreferences(owner, { homeTimezone: null });

  // Not somebody else's to review.
  assert.equal(await markEntityAttributeReviewed(world.accounts.member, project, "stack"), null);
  console.log("dated-context-db: ok (dates on every line, June marked, Still true keeps the text)");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
