/**
 * Connecting an agent with OrangeCat makes the Loki account a website sign-in
 * would have made (src/lib/mcp/account.ts), against a real Postgres.
 *
 * Same rules as sites-db: TEST_DATABASE_URL, or DATABASE_URL in CI.
 */
const target =
  process.env.TEST_DATABASE_URL ??
  (process.env.CI === "true" ? process.env.DATABASE_URL : undefined);
if (!target) {
  console.log("mcp-account-db: SKIP — needs TEST_DATABASE_URL (or CI=true with DATABASE_URL).");
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main(): Promise<number> {
  const { randomUUID } = await import("node:crypto");
  const { readFileSync } = await import("node:fs");
  const { eq, sql } = await import("drizzle-orm");
  const { db } = await import("@/db");
  const { users } = await import("@/db/schema");
  const { getOrgMembershipCount } = await import("@/db/queries/orgs");
  const { lokiUserForActor } = await import("@/lib/mcp/account");

  let failed = 0;
  const check = (name: string, ok: boolean) => {
    console.log(`  ${ok ? "✓" : "✗"} ${name}`);
    if (!ok) failed++;
  };
  const rows = (actor: string) => db.select().from(users).where(eq(users.orangecatActorId, actor));

  // Production runs on AccountKit since the switch (docs/architecture/
  // accountkit-migration.md), where this trigger gives every new user the
  // account the website signs in to. The CI schema has neither it nor its
  // functions, so take both from the files that install them.
  const migration = readFileSync("drizzle/0130_accountkit_staging.sql", "utf8");
  for (const part of migration.split("--> statement-breakpoint")) {
    if (part.includes("CREATE OR REPLACE FUNCTION")) await db.execute(sql.raw(part));
  }
  const trigger = /CREATE TRIGGER loki_accountkit_from_users[^;]+;/.exec(
    readFileSync("scripts/db/accountkit-import.sql", "utf8"),
  )?.[0];
  if (!trigger) throw new Error("accountkit-import.sql no longer creates the trigger");
  const dropTrigger = sql`DROP TRIGGER IF EXISTS loki_accountkit_from_users ON users`;
  await db.execute(dropTrigger);
  await db.execute(sql.raw(trigger));

  process.env.LOKI_SIGNUPS_OPEN = "false";
  const closed = randomUUID();
  check("sign-ups closed: no account", (await lokiUserForActor(closed)) === null);
  check("and no row left behind", (await rows(closed)).length === 0);

  process.env.LOKI_SIGNUPS_OPEN = "true";
  const actor = randomUUID();
  const ids = await Promise.all([1, 2, 3].map(() => lokiUserForActor(actor)));
  const made = await rows(actor);
  check("three first requests at once make one account", made.length === 1);
  check("and all three get it", !!ids[0] && ids.every((id) => id === made[0]?.id));
  check("no made-up address is stored", made[0]?.email === null);
  check("they have a workspace", (await getOrgMembershipCount(made[0].id)) === 1);
  const [linked] = await db.execute<{ user_id: string }>(
    sql`SELECT user_id FROM auth_accounts WHERE provider_id = 'orangecat' AND account_id = ${actor}`,
  );
  check("signing in on the website finds the same account", linked?.user_id === made[0].id);

  process.env.LOKI_SIGNUPS_OPEN = "false";
  check(
    "an existing account still connects while sign-ups are closed",
    (await lokiUserForActor(actor)) === made[0].id,
  );
  check("an id that is not an actor makes nothing", (await lokiUserForActor("nobody")) === null);

  await db.delete(users).where(eq(users.id, made[0].id));
  await db.execute(dropTrigger);
  return failed;
}

main().then(
  (failed) => {
    console.log(failed ? `mcp-account-db: ${failed} failed` : "mcp-account-db: all passed");
    process.exit(failed ? 1 : 0);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
