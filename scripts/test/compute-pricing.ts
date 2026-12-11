// What using someone's machine costs (lib/compute/pricing; redesign PRD 7.11,
// item R12.9): the five options side by side, and paid sharing off.
import assert from "node:assert/strict";
import {
  computeSalesOpen,
  creditPerHour,
  dynamicFactor,
  quote,
  settleCredit,
  suggestedPrice,
  type Market,
  type Offer,
} from "../../src/lib/compute/pricing";

const market: Market = { similarPricesPerHour: [0.2, 0.3, 0.5], waitingJobs: 3, freeMachines: 2 };
const offer = (over: Partial<Offer>): Offer => ({
  mode: "free",
  size: "medium",
  gpu: false,
  ownerPricePerHour: null,
  ...over,
});

// ── Paid sharing is off: this is the state the build ships in ───────────────
assert.equal(computeSalesOpen({}), false, "unset is off");
assert.equal(computeSalesOpen({ LOKI_COMPUTE_SALES_OPEN: "true" }), false, "only 1 is on");
assert.equal(computeSalesOpen({ LOKI_COMPUTE_SALES_OPEN: "1" }), true);
for (const mode of ["owner", "suggested", "dynamic"] as const) {
  const q = quote(offer({ mode, ownerPricePerHour: 0.4 }), 2, market, false);
  assert.equal(q.kind, "none", `${mode} quotes nothing while paid sharing is off`);
  assert.match(q.basis, /Paid sharing is not open yet/);
}
// Free and credit work without it.
assert.deepEqual(quote(offer({ mode: "free" }), 2, market), {
  kind: "free",
  total: 0,
  perHour: 0,
  basis: "Free: its owner shares it with you.",
});
assert.deepEqual(quote(offer({ mode: "credit", size: "large", gpu: true }), 1.5, market), {
  kind: "credit",
  perHour: 8,
  total: 12,
  basis: "Compute credit, no money: 8 an hour for a large machine with a GPU.",
});
assert.equal(creditPerHour({ size: "small", gpu: false }), 1);
// No price for a job whose length is not known.
assert.equal(quote(offer({ mode: "credit" }), 0, market).kind, "none");

// ── Credit: what one spends the other earns; nothing is minted ──────────────
{
  const start = { ana: 5, ben: 0 };
  const done = settleCredit(start, { user: "ana", owner: "ben", credit: 4 });
  assert.deepEqual(done, { balances: { ana: 1, ben: 4 }, ok: true, why: null });
  const sum = (b: Record<string, number>) => Object.values(b).reduce((a, c) => a + c, 0);
  assert.equal(sum(done.balances), sum(start));
  // Not enough: refused, nothing changes, and the way to earn is said.
  const short = settleCredit(done.balances, { user: "ana", owner: "ben", credit: 3 });
  assert.equal(short.ok, false);
  assert.deepEqual(short.balances, { ana: 1, ben: 4 });
  assert.match(short.why!, /Not enough credit: 1 held, 3 needed/);
  // One's own machine costs nothing.
  assert.deepEqual(settleCredit(start, { user: "ana", owner: "ana", credit: 9 }).balances, start);
}

// ── The three money options, with the switch on (as a test only) ────────────
{
  const on = (o: Offer, hours: number, m: Market = market) => quote(o, hours, m, true);
  // 1. The owner's price.
  assert.deepEqual(on(offer({ mode: "owner", ownerPricePerHour: 0.4 }), 2.5, market), {
    kind: "money",
    perHour: 0.4,
    total: 1,
    basis: "The price its owner set.",
  });
  assert.equal(on(offer({ mode: "owner" }), 2, market).kind, "none");

  // 2. Loki's suggestion: the middle of similar machines; the owner's number wins.
  assert.equal(suggestedPrice([0.5, 0.2, 0.3]), 0.3);
  assert.equal(suggestedPrice([0.2, 0.4]), 0.3);
  assert.equal(suggestedPrice([]), null);
  assert.equal(suggestedPrice([0, -1, Number.NaN]), null, "nothing real to compare with");
  const s = on(offer({ mode: "suggested" }), 2, market);
  assert.equal(s.kind === "money" && s.perHour, 0.3);
  assert.match(s.basis, /the middle price of 3 similar machines/);
  const changed = on(offer({ mode: "suggested", ownerPricePerHour: 0.25 }), 2, market);
  assert.equal(changed.kind === "money" && changed.total, 0.5);
  assert.equal(
    on(offer({ mode: "suggested" }), 2, { ...market, similarPricesPerHour: [] }).kind,
    "none",
    "no suggestion is made up when there is nothing to compare with",
  );

  // 3. Dynamic: demand over supply, never outside the band, fixed for the job.
  assert.equal(dynamicFactor({ waitingJobs: 3, freeMachines: 2 }), 1.5);
  assert.equal(dynamicFactor({ waitingJobs: 50, freeMachines: 1 }), 2, "never above the band");
  assert.equal(dynamicFactor({ waitingJobs: 0, freeMachines: 9 }), 0.5, "never below it");
  assert.equal(dynamicFactor({ waitingJobs: 4, freeMachines: 0 }), 2);
  assert.equal(dynamicFactor({ waitingJobs: 0, freeMachines: 0 }), 1);
  const d = on(offer({ mode: "dynamic" }), 2, market);
  assert.deepEqual(d, {
    kind: "money",
    perHour: 0.45,
    total: 0.9,
    basis: "Set by demand now: 3 waiting, 2 free, so 1.5 times the usual 0.3. Fixed for this job.",
  });
}
console.log("compute-pricing: ok");
