/**
 * Sign-up invitations against a real Postgres (src/lib/auth/signup-invites.ts):
 * hashed at rest, taken once (even by ten requests at the same instant), for
 * the invited address only, never after expiry or revocation; accepting makes
 * exactly one account with the invited address.
 *
 * Same rules as token-session-db: TEST_DATABASE_URL, or DATABASE_URL in CI.
 */
const target =
  process.env.TEST_DATABASE_URL ??
  (process.env.CI === "true" ? process.env.DATABASE_URL : undefined);
if (!target) {
  console.log(
    "signup-invites-db: SKIP — needs TEST_DATABASE_URL (or CI=true with DATABASE_URL). " +
      "It writes rows, so it never borrows a dev database by default.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;
delete process.env.LOKI_SIGNUPS_OPEN;

async function main(): Promise<number> {
  const { db } = await import("@/db");
  const { eq, sql } = await import("drizzle-orm");
  const { invitations, users } = await import("@/db/schema");
  const inv = await import("@/lib/auth/signup-invites");
  const q = await import("@/db/queries/invitations");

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

  const stamp = Date.now();
  const [operator] = await db
    .insert(users)
    .values({ name: "Invite operator", email: `invite-op-${stamp}@example.test` })
    .returning({ id: users.id });
  const address = (n: string) => `invitee-${n}-${stamp}@example.test`;
  const made: string[] = [];

  try {
    await check("hashed at rest: the raw token is nowhere in the row", async () => {
      const { invitation, rawToken } = await q.createInvitation(operator.id, address("hash"));
      const [row] = await db.select().from(invitations).where(eq(invitations.id, invitation.id));
      assert(!JSON.stringify(row).includes(rawToken), "raw token stored");
      assert(row.tokenHash === inv.hashInviteToken(rawToken), "hash mismatch");
      assert(row.expiresAt.getTime() - row.createdAt.getTime() > 71 * 3600_000, "~72h");
    });

    await check("taken once: ten concurrent takes, exactly one wins", async () => {
      const { rawToken } = await q.createInvitation(operator.id, address("race"));
      const results = await Promise.all(
        Array.from({ length: 10 }, () => inv.consumeInvite({ rawToken, email: address("race") })),
      );
      assert(results.filter(Boolean).length === 1, `${results.filter(Boolean).length} won`);
      assert(
        (await inv.consumeInvite({ rawToken, email: address("race") })) === null,
        "used again",
      );
    });

    await check("another address, expired, revoked: never taken", async () => {
      const a = await q.createInvitation(operator.id, address("other"));
      assert(
        (await inv.consumeInvite({ rawToken: a.rawToken, email: address("nope") })) === null,
        "other address",
      );
      const b = await q.createInvitation(operator.id, address("old"));
      await db
        .update(invitations)
        .set({ expiresAt: sql`now() - interval '1 minute'` })
        .where(eq(invitations.id, b.invitation.id));
      assert(
        (await inv.consumeInvite({ rawToken: b.rawToken, email: address("old") })) === null,
        "expired",
      );
      const c = await q.createInvitation(operator.id, address("gone"));
      assert(await q.revokeInvitation(c.invitation.id, operator.id), "revoke");
      assert(
        (await inv.consumeInvite({ rawToken: c.rawToken, email: address("gone") })) === null,
        "revoked",
      );
      assert(
        (await inv.consumeInvite({
          rawToken: a.rawToken,
          email: address("OTHER").toUpperCase(),
        })) !== null,
        "case-insensitive address",
      );
    });

    await check("accept: one account, the invited address, the invitation records it", async () => {
      const { invitation, rawToken } = await q.createInvitation(operator.id, address("accept"));
      const out = await q.acceptInvitation(rawToken, "Invitee", "scrypt-hash");
      assert("userId" in out, JSON.stringify(out));
      made.push(out.userId);
      const [u] = await db.select().from(users).where(eq(users.id, out.userId));
      assert(u.email === address("accept"), "address");
      const [row] = await db.select().from(invitations).where(eq(invitations.id, invitation.id));
      assert(row.usedBy === out.userId && row.usedAt, "used_by/used_at");
      const again = await q.acceptInvitation(rawToken, "Twice", "scrypt-hash");
      assert("error" in again, "second accept refused");
    });

    await check(
      "register path: createUser with the token makes the account; without, nothing",
      async () => {
        const { createUser } = await import("@/db/queries/users");
        const { rawToken } = await q.createInvitation(operator.id, address("reg"));
        let refused = false;
        await createUser({ name: "No", email: address("reg"), passwordHash: "h" }).catch(
          () => (refused = true),
        );
        assert(refused, "no token refused");
        const user = await createUser({
          name: "Yes",
          email: address("reg"),
          passwordHash: "h",
          inviteToken: rawToken,
        });
        made.push(user.id);
        let twice = false;
        await createUser({
          name: "Two",
          email: address("reg2"),
          passwordHash: "h",
          inviteToken: rawToken,
        }).catch(() => (twice = true));
        assert(twice, "the same token cannot make a second account");
      },
    );
  } finally {
    for (const id of made)
      await db
        .delete(users)
        .where(eq(users.id, id))
        .catch(() => {});
    await db
      .delete(invitations)
      .where(eq(invitations.createdBy, operator.id))
      .catch(() => {});
    await db
      .delete(users)
      .where(eq(users.id, operator.id))
      .catch(() => {});
  }

  console.log(`\nsignup-invites-db: ${passed} passed, ${failures.length} failed`);
  return failures.length ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
