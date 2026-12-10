/**
 * Named fixture accounts for tests and walks, on a scratch database only
 * (redesign PRD 5.3, item R4.1): an owner, a member, a client and a
 * first-time person. Never real people: every address ends in
 * `@fixture.invalid`, a domain that cannot receive mail.
 *
 *   DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… \
 *     FIXTURE_PASSWORD=… npx tsx scripts/prd-fixture-accounts.ts
 *
 * It refuses any database that is not on this machine and named "scratch":
 * a production database is never a place for fixture people. Running it again
 * changes nothing that exists.
 *
 * Prints the account ids and the owner's project id as JSON. The owner's id
 * is what `LOKI_OPERATOR_USER_ID` must be for owner-only screens.
 */
import { eq } from "drizzle-orm";
import { isScratchDatabase } from "@/lib/prd-build/scratch";

export const FIXTURE_ACCOUNTS = [
  { key: "owner", name: "Fixture Owner", username: "fixture-owner", onboarded: true },
  { key: "member", name: "Fixture Member", username: "fixture-member", onboarded: true },
  { key: "client", name: "Fixture Client", username: "fixture-client", onboarded: true },
  // A first-time person has an account and nothing else: no username yet.
  { key: "first-time", name: "Fixture First Time", username: null, onboarded: false },
] as const;

const emailOf = (key: string) => `${key}@fixture.invalid`;

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (!isScratchDatabase(url)) {
    console.error(
      'Refused: DATABASE_URL must be a database on this machine whose name contains "scratch".',
    );
    process.exit(2);
  }
  const password = process.env.FIXTURE_PASSWORD;
  if (!password || password.length < 12) {
    console.error("Refused: set FIXTURE_PASSWORD (12 characters or more). None is built in.");
    process.exit(2);
  }

  // Imported after the check, so nothing connects to a database it refused.
  const { db } = await import("@/db");
  const { users, entities, userProjects } = await import("@/db/schema");
  const { hashPassword } = await import("@/lib/password");
  const passwordHash = await hashPassword(password);

  const ids: Record<string, string> = {};
  for (const account of FIXTURE_ACCOUNTS) {
    const email = emailOf(account.key);
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (existing) {
      ids[account.key] = existing.id;
      continue;
    }
    const [created] = await db
      .insert(users)
      .values({
        name: account.name,
        email,
        passwordHash,
        emailVerified: new Date(),
        username: account.username,
        onboardedAt: account.onboarded ? new Date() : null,
      })
      .returning({ id: users.id });
    ids[account.key] = created.id;
  }

  // The owner's project: the repository whose PRD the walk reads.
  const gitUrl = process.env.FIXTURE_GIT_URL ?? "https://github.com/bitbaum/loki";
  const name = process.env.FIXTURE_PROJECT ?? "loki";
  const [project] = await db
    .select({ id: userProjects.id, entityProjectId: userProjects.entityProjectId })
    .from(userProjects)
    .where(eq(userProjects.userId, ids.owner));
  let projectId = project?.entityProjectId ?? null;
  if (!project) {
    const [entity] = await db
      .insert(entities)
      .values({ userId: ids.owner, name, type: "project", gitUrl, source: "fixture" })
      .returning({ id: entities.id });
    await db
      .insert(userProjects)
      .values({ userId: ids.owner, name, gitUrl, entityProjectId: entity.id });
    projectId = entity.id;
  }

  console.log(JSON.stringify({ accounts: ids, ownerProjectId: projectId, gitUrl }, null, 2));
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
