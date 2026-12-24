/**
 * Shares of a computer against a real Postgres: taken once, never by the
 * owner, changed only by the owner, ended by either side, and seen by nobody
 * else. Needs TEST_DATABASE_URL (a scratch database); skipped without one.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

async function main(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.log("machine-shares-db: SKIP (no TEST_DATABASE_URL)");
    return;
  }
  assert.ok(isScratchDatabase(url), "TEST_DATABASE_URL must name a scratch database");
  process.env.DATABASE_URL = url;
  const { db } = await import("@/db");
  const { machines, users } = await import("@/db/schema");
  const { inArray } = await import("drizzle-orm");
  const q = await import("@/db/queries/machine-shares");
  const { getOwnMachine } = await import("@/db/queries/machines");
  const [owner, guest, third] = [randomUUID(), randomUUID(), randomUUID()];
  const people = [owner, guest, third];
  await db.insert(users).values(people.map((id) => ({ id, email: `${id}@example.test` })));
  try {
    const machineId = `m-${randomUUID()}`;
    // The same id on another account is another computer.
    await db.insert(machines).values([
      { userId: owner, machineId, channel: "local", name: "desk" },
      { userId: third, machineId, channel: "local", name: "not-this-one" },
    ]);
    assert.equal(await getOwnMachine(guest, machineId), null);

    const { token } = await q.createMachineShare({
      ownerUserId: owner,
      machineId,
      email: null,
      mode: "ask",
    });
    const share = (await q.getMachineShareByToken(token))!.share;
    assert.notEqual(share.tokenHash, token, "only the hash is kept");
    assert.equal(await q.acceptMachineShare(share.id, owner), false, "never by its owner");
    assert.equal(await q.acceptMachineShare(share.id, guest), true);
    assert.equal(await q.acceptMachineShare(share.id, third), false, "once");

    const seen = await q.listSharesWithGuest(guest);
    assert.deepEqual(
      seen.map((s) => s.machineName),
      ["desk"],
    );
    assert.equal((await q.listSharesWithGuest(third)).length, 0);
    assert.equal((await q.listSharesByOwner(third)).length, 0);

    assert.equal(await q.setMachineShareMode(guest, share.id, "trusted"), false, "owner only");
    assert.equal(await q.setMachineShareMode(owner, share.id, "idle"), true);
    assert.equal(await q.endMachineShare(third, share.id), false, "not a stranger's to end");
    assert.equal(await q.endMachineShare(guest, share.id), true, "the guest may leave");
    assert.equal((await q.listSharesWithGuest(guest)).length, 0);

    // Agreed elsewhere: active at once, and over by itself on its end date.
    const grant = { ownerUserId: owner, machineId, guestUserId: guest, mode: "idle" as const };
    const soon = new Date(Date.now() + 1500);
    assert.equal(
      await q.grantMachineShare({ ...grant, guestUserId: owner, expiresAt: null }),
      null,
    );
    assert.equal(await q.grantMachineShare({ ...grant, machineId: "nope", expiresAt: null }), null);
    assert.ok(await q.grantMachineShare({ ...grant, expiresAt: soon }));
    assert.equal((await q.listSharesWithGuest(guest)).length, 1);
    await new Promise((r) => setTimeout(r, 1700));
    assert.equal((await q.listSharesWithGuest(guest)).length, 0);
    assert.equal((await q.listSharesByOwner(owner)).length, 0);
  } finally {
    await db.delete(users).where(inArray(users.id, people));
  }
  console.log("machine-shares-db: ok");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
