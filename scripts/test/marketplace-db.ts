/**
 * The marketplace against a real Postgres: one listing per computer, a price
 * fixed when asked, access exactly once under a double press, ended by either
 * side or by its time, and nothing for a stranger. Needs TEST_DATABASE_URL (a
 * scratch database); skipped without one.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

async function main(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !isScratchDatabase(url)) {
    console.log("marketplace-db: SKIP — needs TEST_DATABASE_URL, a scratch database here.");
    return;
  }
  process.env.DATABASE_URL = url;
  const { db } = await import("@/db");
  const { computeAsks, computeListings, machines, users } = await import("@/db/schema");
  const { eq, inArray } = await import("drizzle-orm");
  const L = await import("@/db/queries/compute-listings");
  const A = await import("@/db/queries/compute-asks");
  const C = await import("@/db/queries/compute-marketplace");
  const { listSharesWithGuest } = await import("@/db/queries/machine-shares");
  const { machineFacts, OPEN_ASKS_PER_PERSON } = await import("@/lib/compute/market");
  const { loadMarket } = await import("@/lib/compute/market-view");

  const [owner, guest, third] = [randomUUID(), randomUUID(), randomUUID()];
  const people = [owner, guest, third];
  await db.insert(users).values(
    people.map((id, i) => ({
      id,
      email: `${id}@example.test`,
      name: ["Anna", "Ben", null][i],
      emailVerified: i < 2 ? new Date() : null,
    })),
  );
  try {
    const on = new Date();
    const seal = { ready: true, check: on.getTime(), at: on.toISOString() };
    const [desk, lap] = [`m-${randomUUID()}`, `m-${randomUUID()}`];
    await db.insert(machines).values(
      [desk, lap].map((machineId) => ({
        userId: owner,
        machineId,
        channel: "local",
        name: "secret-host",
        guestsOnAt: on,
        guestSeal: seal,
      })),
    );
    const reported = { facts: machineFacts({ cpus: 8 }), reportedAt: new Date() };
    const free = { unit: "free", rappen: 0 } as const;
    const priced = { unit: "hour", rappen: 200 } as const;
    const base = { goodFor: "Images", maxHours: 24 };
    const page = "https://orangecat.ch/anna";

    // Two presses of Save make one listing.
    const value = { ...base, title: "Desk PC", price: free, payUrl: null };
    const made = await Promise.all([
      L.createListing(owner, desk, value, reported),
      L.createListing(owner, desk, value, reported),
    ]);
    assert.equal(made.filter((m) => "id" in m).length, 1, "one listing per computer");
    const first = made.find((m) => "id" in m) as { id: string };
    const second = (await L.createListing(
      owner,
      lap,
      { ...base, title: "Laptop", price: priced, payUrl: page },
      reported,
    )) as { id: string };

    // A draft is nobody else's business, and only its owner publishes it.
    assert.equal(await L.getLiveListing(first.id), null);
    assert.equal(await L.publishListing(guest, first.id, reported), false);
    assert.equal(await L.publishListing(owner, first.id, reported), true);
    assert.equal(await L.publishListing(owner, second.id, reported), true);
    const seen = await loadMarket(guest, true);
    assert.equal(seen.listings.filter((l) => l.owner === "Anna").length, 2);
    const wire = JSON.stringify(seen);
    for (const secret of ["secret-host", desk, lap, `${owner}@example.test`, owner])
      assert.equal(wire.includes(secret), false, "a stranger never learns this");
    assert.equal(seen.emailConfirmed, true);
    assert.equal((await loadMarket(third, true)).emailConfirmed, false);

    // The agreement is kept per side, once.
    await L.agreeToRules(guest, "guest");
    await L.agreeToRules(guest, "guest");
    assert.deepEqual((await L.marketStanding(guest)).agreed, ["guest"]);

    // Free: asked once, granted once, however often it is pressed.
    const ask = { hours: 2, note: null, seen: free };
    assert.equal((await A.askForListing(owner, first.id, ask)).ok, false, "not one's own");
    assert.equal((await A.askForListing(guest, first.id, { ...ask, hours: 25 })).ok, false);
    const asked = await Promise.all([
      A.askForListing(guest, first.id, ask),
      A.askForListing(guest, first.id, ask),
    ]);
    assert.equal(asked.filter((a) => a.ok).length, 1, "a double press asks once");
    const one = asked.find((a) => a.ok) as { ok: true; ask: { id: string } };
    assert.equal(await A.startAsk(guest, one.ask.id, "free"), null, "only its owner says yes");
    assert.equal(await A.startAsk(owner, one.ask.id, "paid"), null, "nothing was to be paid");
    const started = await Promise.all([
      A.startAsk(owner, one.ask.id, "free"),
      A.startAsk(owner, one.ask.id, "free"),
    ]);
    assert.equal(started.filter(Boolean).length, 1, "a double press grants once");
    const shares = await listSharesWithGuest(guest);
    assert.deepEqual(
      shares.map((s) => s.machineName),
      ["Desk PC"],
      "the guest knows it by its title",
    );
    assert.equal(await A.withdrawAsk(guest, one.ask.id), null, "too late to withdraw");
    assert.equal(await L.deleteListing(owner, first.id), "in-use");
    assert.equal(await A.endAsk(third, one.ask.id), null, "not a stranger's to end");
    assert.ok(await A.endAsk(guest, one.ask.id));
    assert.equal((await listSharesWithGuest(guest)).length, 0, "ending takes the access away");
    assert.equal(await A.endAsk(owner, one.ask.id), null, "once");

    // Priced: the price is the one the person saw, and stays.
    const pay = { hours: 3, note: "x", seen: priced };
    const stale = await A.askForListing(guest, second.id, { ...pay, seen: free });
    assert.equal(!stale.ok && stale.status, 409);
    const two = await A.askForListing(guest, second.id, pay);
    assert.ok(two.ok);
    await L.editListing(owner, second.id, {
      ...base,
      title: "Laptop",
      price: { unit: "hour", rappen: 900 },
      payUrl: "https://orangecat.ch/other",
    });
    const id = two.ask.id;
    assert.equal(await A.startAsk(owner, id, "paid"), null, "yes comes first");
    assert.equal(await A.startAsk(owner, id, "free"), null, "a priced one is never free");
    const yes = await A.acceptPricedAsk(owner, id);
    assert.deepEqual([yes?.totalRappen, yes?.payUrl], [600, page]);
    assert.equal(await A.acceptPricedAsk(owner, id), null, "once");
    assert.equal((await listSharesWithGuest(guest)).length, 0, "no access before the payment");
    const paying = (await loadMarket(guest, true)).asks.find((a) => a.id === id);
    assert.deepEqual([paying?.payUrl, paying?.cost], [page, "CHF 6"]);
    assert.equal(
      (await loadMarket(owner, true)).asks.find((a) => a.id === id)?.payUrl,
      null,
      "the page to pay on is for the one who pays",
    );
    assert.equal(await L.deleteListing(owner, second.id), "in-use", "they may have paid");

    // The site owner's pause stops new access, and lifting it lets it go on.
    assert.ok(await L.setListingBlocked(third, second.id, "Looks wrong"));
    assert.equal(await L.setListingBlocked(third, second.id, "again"), null);
    assert.equal(await A.startAsk(owner, id, "paid"), null);
    assert.equal(await L.publishListing(owner, second.id, reported), false, "not hers to lift");
    assert.ok(await L.setListingBlocked(third, second.id, null));

    // A caller that died while granting leaves a claim that can be taken again.
    const stuck = (at: number) =>
      db
        .update(computeAsks)
        .set({ state: "starting", changedAt: new Date(at) })
        .where(eq(computeAsks.id, id));
    await stuck(Date.now());
    assert.equal(await A.startAsk(owner, id, "paid"), null, "somebody is at it");
    await stuck(Date.now() - 180_000);
    const live = await A.startAsk(owner, id, "paid");
    assert.equal(live?.state, "active");
    assert.equal((await listSharesWithGuest(guest)).length, 1);

    // Its time is over: it reads as ended, and the same person may ask again.
    await db
      .update(computeAsks)
      .set({ endsAt: new Date(Date.now() - 1) })
      .where(eq(computeAsks.id, id));
    const after = (await loadMarket(guest, true)).asks.find((a) => a.id === id);
    assert.equal(after?.state, "ended");
    const again = await A.askForListing(guest, second.id, {
      ...pay,
      seen: { unit: "hour", rappen: 900 },
    });
    assert.ok(again.ok);
    assert.equal((await A.withdrawAsk(guest, again.ask.id))?.state, "withdrawn");
    assert.equal(await A.declineAsk(owner, again.ask.id, "no"), null, "already taken back");

    // Taking a listing down answers who still waits.
    const last = await A.askForListing(guest, first.id, ask);
    assert.ok(last.ok);
    assert.equal(await L.deleteListing(owner, first.id), "deleted");
    const declined = (await loadMarket(guest, true)).asks.find((a) => a.id === last.ask.id);
    assert.equal(declined?.state, "declined");
    assert.ok(
      "id" in (await L.createListing(owner, desk, value, reported)),
      "it can be listed anew",
    );

    // Limits hold.
    await db.insert(computeAsks).values(
      Array.from({ length: OPEN_ASKS_PER_PERSON }, () => ({
        listingId: first.id,
        ownerUserId: owner,
        guestUserId: third,
        machineId: desk,
        title: "x",
        hours: 1,
        priceUnit: "free",
        priceRappen: 0,
        totalRappen: 0,
        state: "declined",
      })),
    );
    const open = await A.askForListing(third, second.id, {
      ...pay,
      seen: { unit: "hour", rappen: 900 },
    });
    assert.ok(open.ok, "answered requests do not count as open");

    // Reports: once per person.
    assert.equal(await L.reportListing(guest, second.id, "wrong"), "saved");
    assert.equal(await L.reportListing(guest, second.id, "wrong"), "already");
    const office = await L.listListingsForSiteOwner();
    const report = office.reports.find((r) => r.listingId === second.id);
    assert.ok(report);
    assert.equal(await L.closeReport(report.id), true);
    assert.equal(await L.closeReport(report.id), false);

    // A computer that fails its own test, or whose owner takes no guests, is not shown.
    const laptopIs = (set: { guestsOnAt?: Date | null; guestSeal?: typeof seal }) =>
      db.update(machines).set(set).where(eq(machines.machineId, lap));
    await laptopIs({ guestSeal: { ...seal, ready: false } });
    assert.equal(await L.getLiveListing(second.id), null);
    await laptopIs({ guestSeal: seal, guestsOnAt: null });
    assert.equal(await L.getLiveListing(second.id), null);
    await laptopIs({ guestsOnAt: on });
    assert.ok(await L.getLiveListing(second.id));

    // A silent computer is not shown.
    await db
      .update(machines)
      .set({ lastSeenAt: new Date(Date.now() - 8 * 86_400_000) })
      .where(eq(machines.machineId, lap));
    assert.equal(await L.getLiveListing(second.id), null);

    // Loki Cloud: one open request per offer, answered once.
    const wish = { offer: "gpu-hours", note: null, priceWords: null };
    const [w1, w2] = await Promise.all([
      C.saveCloudRequest(guest, wish),
      C.saveCloudRequest(guest, wish),
    ]);
    assert.equal(w1.id, w2.id);
    assert.ok((await C.listCloudRequests()).some((r) => r.request.id === w1.id));
    assert.ok(await C.answerCloudRequest(w1.id, "accepted", "Write to me"));
    assert.equal(await C.answerCloudRequest(w1.id, "declined", "No"), null);
    assert.equal((await C.listOwnCloudRequests(guest))[0]?.answer, "Write to me");
    const words = { title: "GPU", from: "a", to: "b" };
    await C.saveCloudPrice(third, "gpu-hours", { unit: "hour", rappen: 300 }, words);
    assert.deepEqual((await C.readCloudPrices()).get("gpu-hours"), { unit: "hour", rappen: 300 });
    await C.saveCloudPrice(third, "gpu-hours", null, words);
    assert.equal((await C.readCloudPrices()).has("gpu-hours"), false);

    const kept = await db.select().from(computeListings).where(eq(computeListings.userId, owner));
    assert.equal(kept.length, 3);
  } finally {
    const { controlAuditEvents } = await import("@/db/schema/control-audit-events");
    await db.delete(controlAuditEvents).where(inArray(controlAuditEvents.userId, people));
    await db.delete(users).where(inArray(users.id, people));
  }
  console.log("marketplace-db: ok");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
