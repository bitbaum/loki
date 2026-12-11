// The order a handed-over PRD is built in (lib/prd/handover; redesign PRD
// 0A.2 step 5, item R5.2): a parked item does not stop the build. Pure.
import assert from "node:assert/strict";
import { handoverPlan } from "../../src/lib/prd/handover";

const item = (id: string, status: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Item ${id}`,
  status,
  session: null,
  reason: "",
  body: null,
  stop: null,
  track: "build",
  phase: "1",
  ...over,
});
const held = (id: string, why: string) =>
  item(id, "held", { session: { heldReason: why }, reason: "Held." });

// ── Nothing running: the first item nothing links to starts ─────────────────
{
  const plan = handoverPlan([
    item("R1", "verified"),
    item("R2", "not-started"),
    item("R3", "not-started"),
  ] as never[]);
  assert.deepEqual(plan.start, { id: "R2", title: "Item R2" });
  assert.equal(plan.next, "R2 starts next.");
  assert.equal(plan.left, 1);
  assert.equal(plan.aside, null);
  assert.equal(plan.stopped, false);
}

// ── One at a time: the next waits for the one being built ───────────────────
{
  const plan = handoverPlan([item("R2", "in-progress"), item("R3", "not-started")] as never[]);
  assert.equal(plan.start, null);
  assert.deepEqual(plan.running, ["R2"]);
  assert.equal(plan.next, "R2 is being built; R3 starts when it is built.");
  // With room for two, it starts.
  assert.equal(
    handoverPlan([item("R2", "in-progress"), item("R3", "not-started")] as never[], 2).start?.id,
    "R3",
  );
}

// ── A parked item does not stop the build (0A.2 step 5) ─────────────────────
{
  const plan = handoverPlan([
    held("R12", "it is waiting for an answer from you"),
    // Names the parked item: it waits.
    item("R12.1", "not-started", { body: "Built on R12's cards." }),
    item("R12.2", "not-started", { stop: "after R12" }),
    // Does not: it goes on.
    item("R13", "not-started", { body: "Activity. Reads R1." }),
    item("R1", "verified"),
  ] as never[]);
  assert.equal(plan.start?.id, "R13");
  assert.deepEqual(plan.parked, [{ id: "R12", why: "it is waiting for an answer from you" }]);
  assert.deepEqual(plan.waiting, [
    { id: "R12.1", on: ["R12"] },
    { id: "R12.2", on: ["R12"] },
  ]);
  assert.equal(
    plan.aside,
    "Set aside for you: R12 (it is waiting for an answer from you). R12.1, R12.2 wait on that; the rest goes on.",
  );
  assert.equal(plan.stopped, false);
}

// ── Only the owner can move it on ───────────────────────────────────────────
{
  const plan = handoverPlan([
    held("R12", "swap is over the gate."),
    item("R12.1", "not-started", { body: "needs R12" }),
  ] as never[]);
  assert.equal(plan.start, null);
  assert.equal(plan.stopped, true);
  assert.equal(plan.next, "Nothing can start until you answer what is set aside.");
  assert.equal(
    plan.aside,
    "Set aside for you: R12 (swap is over the gate). R12.1 waits on it; the rest goes on.",
  );
}

// ── Not this build's: the sign-up track, and what runs before or after ──────
{
  const plan = handoverPlan([
    item("S1", "not-started", { track: "signup" }),
    item("R0.0", "not-started", { phase: "before" }),
    item("R99", "not-started", { phase: "after the release" }),
    item("R7", "not-started", { phase: "2" }),
  ] as never[]);
  assert.equal(plan.start?.id, "R7");
  assert.equal(plan.left, 0);
}
// Everything has work linked: nothing to start, and it says so.
{
  const plan = handoverPlan([item("R1", "verified"), item("R2", "built")] as never[]);
  assert.equal(plan.start, null);
  assert.equal(plan.next, "Every item of this build has work linked to it.");
  assert.equal(plan.stopped, true);
}
console.log("prd-handover: ok");
