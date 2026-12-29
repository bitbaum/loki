/**
 * Adding a machine by code against a real Postgres: no token before a yes,
 * exactly one after it, one person only, nothing once it is over. Needs
 * TEST_DATABASE_URL (a scratch database); skipped without one.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

async function main(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.log("machine-pairing-db: SKIP (no TEST_DATABASE_URL)");
    return;
  }
  assert.ok(isScratchDatabase(url), "TEST_DATABASE_URL must name a scratch database");
  process.env.DATABASE_URL = url;
  const { db } = await import("@/db");
  const { machinePairings, users } = await import("@/db/schema");
  const { eq, inArray } = await import("drizzle-orm");
  const q = await import("@/db/queries/machine-pairings");
  const { validateAgentToken } = await import("@/db/queries/agent-tokens");
  const { pairingHash } = await import("@/lib/machines/pairing");
  const { challengeOf, newDesktopVerifier } = await import("@/lib/machines/desktop-connect");
  const [owner, other] = [randomUUID(), randomUUID()];
  await db.insert(users).values([owner, other].map((id) => ({ id, email: `${id}@example.test` })));
  try {
    const older = await q.startPairing("older");
    assert.equal(await q.approvePairing(older.code, owner), true);
    const olderClaim = await q.claimPairing(older.secret);
    assert.equal(olderClaim.state, "added");
    if (olderClaim.state === "added") {
      assert.equal(olderClaim.machineId, undefined, "an older client gets no machine id");
      assert.equal(olderClaim.machineKey, undefined, "an older client gets no key");
    }

    const one = await q.startPairing("desk", true);
    assert.deepEqual(await q.claimPairing(one.secret), { state: "waiting" });
    assert.equal((await q.findPairing(one.code))?.machineName, "desk");
    assert.equal(await q.approvePairing(one.code, owner), true);
    assert.equal(await q.approvePairing(one.code, other), false, "the first yes stands");
    assert.equal(await q.findPairing(one.code), null, "an answered code is over");
    // Asked twice at once, it is handed out once.
    const both = await Promise.all([q.claimPairing(one.secret), q.claimPairing(one.secret)]);
    const added = both.flatMap((r) => (r.state === "added" ? [r] : []));
    assert.equal(added.length, 1, "one token");
    assert.equal((await validateAgentToken(added[0]!.token))?.userId, owner);
    assert.match(added[0]!.machineId ?? "", /^[0-9a-f-]{36}$/);
    assert.match(added[0]!.machineKey ?? "", /^mk_[0-9a-f]{64}$/);
    assert.deepEqual(await q.claimPairing(one.secret), { state: "over" });

    const late = await q.startPairing("late");
    await q.approvePairing(late.code, owner);
    await db
      .update(machinePairings)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(machinePairings.codeHash, pairingHash(late.code)));
    assert.deepEqual(await q.claimPairing(late.secret), { state: "over" }, "too late is too late");
    assert.deepEqual(await q.claimPairing(late.code), { state: "over" }, "a code is no secret");

    // Loki Desktop, by one yes in the browser (lib/machines/desktop-connect).
    const verifier = newDesktopVerifier();
    const grant = await q.grantDesktop(challengeOf(verifier), "laptop", owner);
    assert.ok(grant);
    assert.equal(await q.grantDesktop(challengeOf(verifier), "laptop", other), null, "one yes");
    assert.equal(await q.claimDesktop(grant, newDesktopVerifier()), null, "only its own secret");
    assert.equal(await q.takeWindowCode(grant), null, "a grant signs no window in");
    const twice = await Promise.all([
      q.claimDesktop(grant, verifier),
      q.claimDesktop(grant, verifier),
    ]);
    const got = twice.flatMap((r) => (r ? [r] : []));
    assert.equal(got.length, 1, "collected once");
    assert.equal((await validateAgentToken(got[0]!.token))?.userId, owner);
    assert.match(got[0]!.machineId, /^[0-9a-f-]{36}$/);
    assert.match(got[0]!.machineKey, /^mk_[0-9a-f]{64}$/);
    assert.equal(await q.takeWindowCode(got[0]!.window), owner);
    assert.equal(await q.takeWindowCode(got[0]!.window), null, "the window signs in once");
    const slow = newDesktopVerifier();
    const old = await q.grantDesktop(challengeOf(slow), "laptop", owner);
    await db
      .update(machinePairings)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(machinePairings.codeHash, pairingHash(old!)));
    assert.equal(await q.claimDesktop(old!, slow), null, "too late is too late");
  } finally {
    await db.delete(users).where(inArray(users.id, [owner, other]));
  }
  console.log("machine-pairing-db: ok");
}

void main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
