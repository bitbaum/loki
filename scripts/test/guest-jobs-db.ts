/**
 * Guest jobs against a real Postgres (R920-R922): who may send, see, allow and
 * stop one; which computer may take it and when; that ending the share is felt
 * at the next report; and that a job whose claim ran out never starts again.
 * Needs TEST_DATABASE_URL (a scratch database); skipped without one.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

async function main(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.log("guest-jobs-db: SKIP (no TEST_DATABASE_URL)");
    return;
  }
  assert.ok(isScratchDatabase(url), "TEST_DATABASE_URL must name a scratch database");
  process.env.DATABASE_URL = url;
  process.env.LOKI_COMPUTER_SHARING = "1";
  const { db } = await import("@/db");
  const { guestJobs, machines, pendingCommands, users } = await import("@/db/schema");
  const { eq, inArray } = await import("drizzle-orm");
  const shares = await import("@/db/queries/machine-shares");
  const q = await import("@/db/queries/guest-jobs");
  const [owner, guest, third] = [randomUUID(), randomUUID(), randomUUID()];
  const people = [owner, guest, third];
  await db.insert(users).values(people.map((id) => ({ id, email: `${id}@example.test` })));
  try {
    const machineId = `m-${randomUUID()}`;
    const other = `m-${randomUUID()}`;
    // The same id on another account is another computer.
    await db.insert(machines).values([
      { userId: owner, machineId, channel: "local", name: "desk" },
      { userId: owner, machineId: other, channel: "local", name: "other" },
      { userId: third, machineId, channel: "local", name: "not-this-one" },
    ]);
    const job = { command: "echo hi", repo: null, ref: null };
    const grant = async (mode: "ask" | "idle" | "trusted") =>
      (await shares.grantMachineShare({
        ownerUserId: owner,
        machineId,
        guestUserId: guest,
        mode,
        expiresAt: null,
      }))!.id;
    const share = await grant("ask");
    const send = async (id = share) => {
      const made = await q.createGuestJob(guest, id, job);
      assert.ok(made.ok, JSON.stringify(made));
      return made.job;
    };
    const stateOf = async (id: string) =>
      (await db.select().from(guestJobs).where(eq(guestJobs.id, id)))[0]!;

    // Not before the computer proved its seal, and only for the guest.
    const early = await q.createGuestJob(guest, share, job);
    assert.deepEqual(early, { ok: false, why: "not-ready" });
    const on = (await q.noteGuestSeal(owner, machineId, null))!.guestsOnAt!;
    assert.ok(on, "a grant lets guests in");
    const seal = { ready: true, check: on.getTime(), at: new Date().toISOString() };
    await q.noteGuestSeal(owner, machineId, seal);
    assert.equal(await q.noteGuestSeal(guest, machineId, seal), null, "not the guest's computer");
    assert.deepEqual(await q.createGuestJob(third, share, job), { ok: false, why: "not-shared" });
    assert.deepEqual(await q.createGuestJob(owner, share, job), { ok: false, why: "not-shared" });

    // Asked first: nothing starts without the owner's yes, and only theirs.
    const first = await send();
    assert.equal(first.state, "waiting");
    assert.equal(await q.claimGuestJob(owner, machineId, true), null);
    assert.equal(
      await q.answerGuestJob(guest, first.id, true),
      null,
      "a guest says yes to nothing",
    );
    assert.equal(await q.answerGuestJob(third, first.id, true), null);
    assert.equal((await q.waitingGuestJobs(owner)).length, 1);
    assert.equal((await q.answerGuestJob(owner, first.id, true))?.state, "queued");

    // Taken by that computer of that account, once.
    assert.equal(await q.claimGuestJob(third, machineId, true), null, "another account's computer");
    assert.equal(await q.claimGuestJob(guest, machineId, true), null);
    assert.equal(await q.claimGuestJob(owner, other, true), null, "another computer of the owner");
    const takes = await Promise.all(
      [1, 2, 3, 4].map(() => q.claimGuestJob(owner, machineId, false)),
    );
    const [claim, ...more] = takes.filter((t) => t !== null);
    assert.ok(claim && more.length === 0, "one of four askers got it");
    assert.equal(claim.command, "echo hi");
    assert.equal(
      (await db.select().from(pendingCommands).where(inArray(pendingCommands.userId, people)))
        .length,
      0,
    );

    // Output joins where it left off; a report sent twice adds nothing.
    const report = (over: Record<string, unknown> = {}) =>
      q.reportGuestJob(owner, claim.id, {
        computer: machineId,
        lease: claim.lease,
        from: 0,
        text: "",
        ...over,
      });
    assert.deepEqual((await report({ text: "one 😀" }))?.answer, { stop: false, have: 6 });
    assert.deepEqual((await report({ text: "one 😀" }))?.answer, { stop: false, have: 6 });
    assert.equal(await report({ lease: randomUUID() }), null, "another claim");
    assert.equal(await report({ computer: other }), null, "another computer");
    assert.equal(
      await q.reportGuestJob(third, claim.id, {
        computer: machineId,
        lease: claim.lease,
        from: 6,
        text: "x",
      }),
      null,
      "another account",
    );
    // An end that says there was more text first asks for that text.
    const end = { state: "done" as const, exitCode: 0, reason: "exit" as const };
    const ahead = await report({ from: 9, text: "z", end });
    assert.deepEqual([ahead?.answer.have, ahead?.finished], [6, null]);
    assert.equal((await report({ from: 6, text: " two", end }))?.finished?.state, "done");
    assert.equal((await stateOf(claim.id)).output, "one 😀 two");
    assert.equal(await report({ from: 10, text: "late" }), null, "over is over");

    // Read by the two of them only.
    assert.equal((await q.getGuestJobFor(guest, claim.id))?.output, "one 😀 two");
    assert.ok(await q.getGuestJobFor(owner, claim.id));
    assert.equal(await q.getGuestJobFor(third, claim.id), null);
    assert.equal((await q.listGuestJobsOnShare(guest, share)).length, 1);
    assert.equal((await q.listGuestJobsOnShare(third, share)).length, 0);
    assert.equal((await q.listGuestJobsOnMachine(owner, machineId)).length, 1);
    assert.equal((await q.listGuestJobsOnMachine(third, machineId)).length, 0);

    // Idle: only while the computer is free. Back to asking counts at once.
    await shares.setMachineShareMode(owner, share, "idle");
    const quiet = await send();
    assert.equal(await q.claimGuestJob(owner, machineId, false), null, "in use");
    await shares.setMachineShareMode(owner, share, "ask");
    assert.equal((await stateOf(quiet.id)).state, "waiting");
    assert.equal(await q.claimGuestJob(owner, machineId, true), null);
    assert.equal(await q.stopGuestJob(third, quiet.id), null, "not a stranger's to stop");
    assert.equal((await q.stopGuestJob(guest, quiet.id))?.state, "stopped");

    // Stop while it runs: the computer hears it at its next report.
    await shares.setMachineShareMode(owner, share, "trusted");
    await send();
    const second = (await q.claimGuestJob(owner, machineId, false))!;
    await send();
    assert.equal(await q.claimGuestJob(owner, machineId, true), null, "one at a time");
    const beat = (c: { id: string; lease: string }, over: Record<string, unknown> = {}) =>
      q.reportGuestJob(owner, c.id, {
        computer: machineId,
        lease: c.lease,
        from: 0,
        text: "",
        ...over,
      });
    assert.equal((await beat(second))?.answer.stop, false);
    await q.stopGuestJob(owner, second.id);
    assert.equal((await beat(second))?.answer.stop, true);
    const stopped = { state: "stopped" as const, exitCode: null, reason: "closed" as const };
    assert.equal((await beat(second, { end: stopped }))?.finished?.reason, "owner");

    // A claim that ran out is over, and nobody starts that job again.
    const lost = (await q.claimGuestJob(owner, machineId, false))!;
    await db
      .update(guestJobs)
      .set({ leaseUntil: new Date(Date.now() - 1) })
      .where(eq(guestJobs.id, lost.id));
    assert.equal(await beat(lost), null, "too late to report");
    const closed = await q.closeStaleGuestJobs(owner, machineId);
    assert.deepEqual(
      closed.map((j) => [j.id, j.state, j.reason]),
      [[lost.id, "failed", "lost"]],
    );
    assert.equal(await q.claimGuestJob(owner, machineId, true), null);

    // Guests off: nothing is handed out, and what runs is told to stop.
    await send();
    const third_ = (await q.claimGuestJob(owner, machineId, false))!;
    assert.equal(await q.setGuestsOn(guest, machineId, false), false, "owner only");
    await q.setGuestsOn(owner, machineId, false);
    const off = await beat(third_, { text: "after" });
    assert.deepEqual(off?.answer, { stop: true, have: 0 });
    await beat(third_, { end: stopped });
    assert.deepEqual(await q.createGuestJob(guest, share, job), { ok: false, why: "not-ready" });
    await q.setGuestsOn(owner, machineId, true);

    // The share ends: the running job hears stop and keeps no more output, the
    // waiting one is over, and the guest no longer sees either.
    await send();
    const last = (await q.claimGuestJob(owner, machineId, false))!;
    const behind = await send();
    await shares.endMachineShare(owner, share);
    assert.equal((await stateOf(behind.id)).reason, "share-ended");
    assert.deepEqual((await beat(last, { text: "secret" }))?.answer, { stop: true, have: 0 });
    assert.equal((await beat(last, { end: stopped }))?.finished?.reason, "share-ended");
    assert.equal(await q.getGuestJobFor(guest, last.id), null);
    assert.ok(await q.getGuestJobFor(owner, last.id), "the owner keeps the record");
    assert.deepEqual(await q.createGuestJob(guest, share, job), { ok: false, why: "not-shared" });

    // An end date does the same by itself.
    const brief = await shares.grantMachineShare({
      ownerUserId: owner,
      machineId,
      guestUserId: guest,
      mode: "trusted",
      expiresAt: new Date(Date.now() + 1_500),
    });
    await send(brief!.id);
    const running = (await q.claimGuestJob(owner, machineId, false))!;
    const never = await send(brief!.id);
    await new Promise((r) => setTimeout(r, 1_700));
    assert.equal((await beat(running))?.answer.stop, true);
    await beat(running, { end: stopped });
    assert.equal(await q.claimGuestJob(owner, machineId, true), null);
    await q.closeStaleGuestJobs(owner, machineId);
    assert.equal((await stateOf(never.id)).state, "stopped");

    // No more than five open at once, also when sent together.
    const busy = await grant("ask");
    const many = await Promise.all(
      Array.from({ length: 9 }, () => q.createGuestJob(guest, busy, job)),
    );
    assert.equal(many.filter((m) => m.ok).length, 5);
  } finally {
    await db.delete(users).where(inArray(users.id, people));
  }
  console.log("guest-jobs-db: ok");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
