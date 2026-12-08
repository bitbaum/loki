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

    // ── Skif DLE-24 S2 / S3 ──────────────────────────────────────────────
    await check("S2: NFKC + lowercase on both sides (a full-width address takes it)", async () => {
      const { rawToken } = await q.createInvitation(operator.id, address("nfkc"));
      const fullWidth = address("nfkc").replace("invitee", "ＩＮＶＩＴＥＥ");
      const taken = await inv.consumeInvite({ rawToken, email: fullWidth });
      assert(taken, "the NFKC form of the address takes its invite");
    });

    await check("S3a: an inbox-proven address takes its live invite with no token", async () => {
      await q.createInvitation(operator.id, address("inbox"));
      const a = await inv.admitNewAccount({
        email: address("inbox").toUpperCase(),
        inviteToken: null,
        emailProven: true,
      });
      assert(a.via === "invite", "admitted by the proven inbox");
      let again = false;
      await inv
        .admitNewAccount({ email: address("inbox"), inviteToken: null, emailProven: true })
        .catch(() => (again = true));
      assert(again, "single-use still");
      let unproven = false;
      await q.createInvitation(operator.id, address("unproven"));
      await inv
        .admitNewAccount({ email: address("unproven"), inviteToken: null })
        .catch(() => (unproven = true));
      assert(unproven, "an address that is only claimed takes nothing");
    });

    await check(
      "S3c: a failed create gives the invite back (release, and the window)",
      async () => {
        const { invitation, rawToken } = await q.createInvitation(operator.id, address("burn"));
        const first = await inv.consumeInvite({ rawToken, email: address("burn") });
        assert(first, "taken");
        await inv.releaseInvite(first.id);
        assert(await inv.consumeInvite({ rawToken, email: address("burn") }), "good again at once");
        // Taken by a create that never attached anyone, longer ago than the window:
        await db
          .update(invitations)
          .set({ usedAt: new Date(Date.now() - inv.INVITE_CLAIM_WINDOW_MS - 60_000), usedBy: null })
          .where(eq(invitations.id, invitation.id));
        assert(
          await inv.consumeInvite({ rawToken, email: address("burn") }),
          "unburned after the window",
        );
        // Attached to a person: used for good.
        await db
          .update(invitations)
          .set({
            usedAt: new Date(Date.now() - inv.INVITE_CLAIM_WINDOW_MS - 60_000),
            usedBy: operator.id,
          })
          .where(eq(invitations.id, invitation.id));
        assert(!(await inv.consumeInvite({ rawToken, email: address("burn") })), "attached = used");
      },
    );

    await check(
      "N-S3c: an unattached invite whose address has an account never reopens",
      async () => {
        const { invitation, rawToken } = await q.createInvitation(operator.id, address("orphan"));
        // Taken by a create that DID finish (the account exists) but whose
        // attach failed, longer ago than the claim window.
        assert(await inv.consumeInvite({ rawToken, email: address("orphan") }), "taken");
        const [person] = await db
          .insert(users)
          .values({ name: "Orphan", email: address("orphan").toUpperCase() })
          .returning({ id: users.id });
        made.push(person.id);
        await db
          .update(invitations)
          .set({ usedAt: new Date(Date.now() - inv.INVITE_CLAIM_WINDOW_MS - 60_000), usedBy: null })
          .where(eq(invitations.id, invitation.id));
        assert(
          !(await inv.consumeInvite({ rawToken, email: address("orphan") })),
          "no second account from one invite (token)",
        );
        assert(
          !(await inv.consumeInviteForProvenEmail(address("orphan"))),
          "nor by a proven inbox",
        );
        // In a transaction, a failed attach throws, so the account rolls back.
        let threw = false;
        await db
          .transaction(async (tx) => {
            await db
              .update(invitations)
              .set({ usedBy: operator.id })
              .where(eq(invitations.id, invitation.id));
            await inv.attachInviteInTx(invitation.id, person.id, tx);
          })
          .catch(() => (threw = true));
        assert(threw, "attachInviteInTx throws when nothing was attached");
      },
    );

    await check("S3b/S7: one rebind, to the recorded verified address only", async () => {
      const { rawToken } = await q.createInvitation(operator.id, address("orig"));
      const other = address("github");
      // Nothing recorded yet: the confirm step has nothing to bind (missing state).
      assert(!(await inv.pendingInviteRebind(rawToken)), "no offer before a refused sign-in");
      assert(!(await inv.rebindInvite(rawToken)), "missing state: refused");
      // An unverified provider address is never recorded.
      assert(!(await inv.offerInviteRebind(rawToken, other, false)), "unverified: no offer");
      assert(!(await inv.rebindInvite(rawToken)), "unverified: still nothing to bind");
      // The same address is no mismatch.
      assert(!(await inv.offerInviteRebind(rawToken, address("orig"), true)), "same address");
      // A verified one is recorded, server-side.
      assert(await inv.offerInviteRebind(rawToken, other, true), "verified: offered");
      const offer = await inv.pendingInviteRebind(rawToken);
      assert(offer?.pendingEmail === other && offer.email === address("orig"), "offer reads back");
      // Another token (tampered cookie) binds nothing.
      assert(!(await inv.rebindInvite(inv.newInviteToken())), "tampered token: refused");
      // A stale record (older than the window) binds nothing.
      await db
        .update(invitations)
        .set({ pendingEmailAt: new Date(Date.now() - inv.INVITE_REBIND_WINDOW_MS - 60_000) })
        .where(eq(invitations.id, offer!.id));
      assert(!(await inv.rebindInvite(rawToken)), "stale state: refused");
      assert(await inv.offerInviteRebind(rawToken, other, true), "offered again");
      const rebound = await inv.rebindInvite(rawToken);
      assert(rebound?.to === other && rebound.from === address("orig"), "rebound, from -> to");
      const [row] = await db.select().from(invitations).where(eq(invitations.id, offer!.id));
      assert(row.invitedEmail === address("orig"), "original address preserved");
      assert(row.email === other && row.reboundAt && !row.pendingEmail, "bound, record cleared");
      assert(await inv.inviteWouldAdmit(rawToken, other), "admits the new address");
      assert(!(await inv.inviteWouldAdmit(rawToken, address("orig"))), "not the old one");
      // A second rebind, to anyone: refused.
      assert(!(await inv.offerInviteRebind(rawToken, address("third"), true)), "no 2nd offer");
      assert(!(await inv.rebindInvite(rawToken)), "no 2nd rebind");
      assert(await inv.consumeInvite({ rawToken, email: other }), "taken once");
      assert(
        !(await inv.offerInviteRebind(rawToken, address("fourth"), true)),
        "a used invite is never offered",
      );
    });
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
