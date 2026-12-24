/**
 * Inviting from the waitlist: the longest waiting first, only confirmed
 * addresses, nobody twice, and nobody loses their place to a mail that did
 * not go out.
 * Run: npx tsx scripts/test/invite-wave.ts
 */
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";

async function main() {
  const { inviteFromWaitlist } = await import("@/lib/auth/invite-wave");
  const { claimLongestWaitingQuery } = await import("@/db/queries/waitlist");
  type Deps = NonNullable<Parameters<typeof inviteFromWaitlist>[2]>;

  const sql = claimLongestWaitingQuery(3).toSQL().sql;
  assert.match(sql, /"confirmed_at" is not null/);
  assert.match(sql, /"invited_at" is null/);
  assert.match(sql, /order by "waitlist_entries"\."confirmed_at" asc/);
  assert.match(sql, /for update skip locked/);

  const queue = ["anna", "ben", "cleo", "dan"].map((n) => ({ id: n, email: `${n}@example.com` }));
  const taken = new Set<string>();
  const mailed: string[] = [];
  let failing = "ben@example.com";
  let room = 99;
  const deps: Deps = {
    claim: async (n) => {
      const next = queue.filter((p) => !taken.has(p.id)).slice(0, n);
      next.forEach((p) => taken.add(p.id));
      return next;
    },
    putBack: async (ids) => ids.forEach((id) => taken.delete(id)),
    invite: async (_operator, email) => {
      if (room-- <= 0) return { ok: false, reason: "too-many" };
      if (email === failing) return { ok: false, reason: "not-sent" };
      mailed.push(email);
      const at = new Date();
      return {
        ok: true,
        invitation: {
          id: email,
          email,
          createdAt: at,
          expiresAt: at,
          usedAt: null,
          revokedAt: null,
        },
      };
    },
  };

  // One mail fails: the others go, and that person is first in line next time.
  assert.deepEqual(await inviteFromWaitlist("op", 3, deps), {
    invited: 2,
    notSent: 1,
    stopped: false,
  });
  assert.deepEqual([...taken], ["anna", "cleo"]);

  // The hourly limit is reached: the rest keep their place.
  failing = "";
  room = 1;
  assert.deepEqual(await inviteFromWaitlist("op", 3, deps), {
    invited: 1,
    notSent: 1,
    stopped: true,
  });
  room = 99;
  await inviteFromWaitlist("op", 3, deps);
  assert.deepEqual(
    mailed,
    ["anna", "cleo", "ben", "dan"].map((n) => `${n}@example.com`),
  );
  assert.equal((await inviteFromWaitlist("op", 3, deps)).invited, 0, "nobody left, nobody twice");

  console.log("✓ invite-wave");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
