// What a handed-over PRD does next (lib/prd-build/handover-step, R5.2): one
// item at a time, by the evidence the page shows; what stops it is said once.
// And the note a running session gets when the PRD has a new version (R5.8).
// Run: npx tsx scripts/test/prd-handover-step.ts
import assert from "node:assert/strict";
import {
  handoverOnPage,
  handoverStep,
  phasesBuilt,
  TRIES_PER_ITEM,
} from "../../src/lib/prd-build/handover-step";
import { newVersionNote } from "../../src/lib/prd/controls";
import { ELSEWHERE_BRIEF, itemBrief } from "../../src/lib/prd/item-brief";
import type { PrdPageItem } from "../../src/lib/prd/page-data";
import { orderQueue } from "../../src/lib/prd/queue";
import { PAUSED_BY_OWNER } from "../../src/lib/prd/sessions";
import { prdItemCanStart, prdItemPrompt } from "../../src/lib/prd/start";

type Over = Partial<Omit<PrdPageItem, "session">> & { session?: unknown };
const item = (id: string, status: PrdPageItem["status"], over: Over = {}) =>
  ({
    id,
    title: `Item ${id}`,
    status,
    phase: "1",
    track: "build",
    body: "",
    stop: null,
    sections: [],
    session: null,
    reason: "",
    order: Number(id.slice(1)),
    ...over,
  }) as unknown as PrdPageItem;
const plan = (...items: PrdPageItem[]) => {
  const keys = [...new Set(items.map((i) => i.phase))];
  return {
    phases: keys.map((key) => ({
      key,
      label: `Phase ${key}`,
      items: items.filter((i) => i.phase === key),
      verified: 0,
    })),
    queue: orderQueue(items),
  };
};
const none = { attempts: {} };
const live = { state: "working", heldReason: null };

// Nothing runs: the next item starts. Something runs: it waits, and says for what.
assert.equal(
  handoverStep(plan(item("R1", "verified"), item("R2", "not-started")), none).start?.id,
  "R2",
);
const busy = handoverStep(
  plan(item("R1", "in-progress", { session: live }), item("R2", "not-started")),
  none,
);
assert.equal(busy.start, null);
assert.match(busy.text, /^R1 is being built\./);
const away = handoverStep(
  plan(item("R1", "in-progress", { session: { ...live, disconnected: true } })),
  none,
);
assert.match(away.text, /R1 is on a machine that is not connected/);

// Held items are set aside; an item that waits for one is not started.
const aside = plan(
  item("R1", "held", { session: { state: "held", heldReason: "a price" } }),
  item("R2", "not-started", { body: "needs R1" }),
  item("R3", "not-started"),
);
assert.equal(handoverStep(aside, none).start?.id, "R3");
const stuck = handoverStep(plan(...aside.phases[0]!.items.slice(0, 2)), none);
assert.equal(stuck.start, null);
assert.equal(stuck.text, "Nothing can start now: R1 waits for your answer.");
assert.deepEqual(
  stuck.tell.map((t) => t.key),
  ["stopped:R1"],
  "told, by a key of its own",
);

// The owner's pause stops it, whatever else could start.
const paused = handoverStep(
  plan(
    item("R1", "held", { session: { state: "held", heldReason: PAUSED_BY_OWNER } }),
    item("R2", "not-started"),
  ),
  none,
);
assert.equal(paused.start, null);
assert.match(paused.text, /^Paused by you\./);

// An item that was started and left nothing is not started for ever.
const twice = { attempts: { R1: TRIES_PER_ITEM } };
assert.equal(
  handoverStep(plan(item("R1", "not-started"), item("R2", "not-started")), twice).start?.id,
  "R2",
);
assert.match(handoverStep(plan(item("R1", "not-started")), twice).text, /R1 was started 2 times/);

// Its own finished pull requests pile up to three; other people's do not count.
const pulls = plan(
  item("R1", "in-progress"),
  item("R2", "in-progress"),
  item("R3", "in-progress"),
  item("R4", "not-started"),
);
assert.equal(handoverStep(pulls, none).start?.id, "R4");
const mine = handoverStep(pulls, { attempts: { R1: 1, R2: 1, R3: 1 } });
assert.equal(mine.start, null);
assert.match(mine.text, /wait to be merged/);

// Done is every item proven; built without proof is not done.
assert.equal(handoverStep(plan(item("R1", "live"), item("R2", "verified")), none).done, true);
const unproven = handoverStep(plan(item("R1", "live"), item("R2", "built")), none);
assert.equal(unproven.done, false);
assert.match(unproven.text, /R2 is built and still without proof/);
assert.equal(handoverStep(plan(), none).done, false, "a plan with no items is not a finished one");

// A phase that is built is told once, with what comes next.
assert.deepEqual(
  phasesBuilt(plan(item("R1", "built"), item("R2", "not-started", { phase: "2" }))),
  [{ key: "phase:1", text: "Phase 1 is built: 1 item, 1 still without proof. Next: Phase 2." }],
);

// The page: who may give the yes, and who gave it.
assert.deepEqual(handoverOnPage(null, "u1", true).state, "none");
const row = {
  userId: "u1",
  version: "2",
  nowText: "R2 starts next.",
  createdAt: new Date("2027-01-04T12:00:00Z"),
  withdrawnAt: null,
  doneAt: null,
} as Parameters<typeof handoverOnPage>[0];
assert.equal(handoverOnPage(row, "u1", true).state, "open");
assert.equal(handoverOnPage(row, "u2", false).mine, false);
assert.equal(handoverOnPage({ ...row!, withdrawnAt: new Date() }, "u1", true).state, "none");

// ── A newer version reaches a running session once, as text ─────────────────
const note = newVersionNote({
  slug: "shop",
  from: "2.1",
  to: "2.3",
  changes: [
    { version: "2.3", when: "4 Jan", text: 'the "hours" page' },
    { version: "2.2", when: "3 Jan", text: "shelves" },
    { version: "2.1", when: "2 Jan", text: "the start" },
  ],
});
assert.match(note, /is at version 2\.3 now; you started from 2\.1\. Do not start over\./);
assert.match(note, /"2\.3, 4 Jan: the \\"hours\\" page"/);
assert.doesNotMatch(note, /the start/, "only what is new to it");

// ── Its machine is gone: the item may go on elsewhere, from the pushed work ──
assert.equal(prdItemCanStart("in-progress"), false);
assert.equal(prdItemCanStart("in-progress", true), true);
assert.equal(itemBrief({ session: { disconnected: true } }), ELSEWHERE_BRIEF);
// A private PRD's text is never asked into the repository.
assert.equal(itemBrief({ added: true }, true), "");
const prompt = prdItemPrompt({
  slug: "shop",
  version: "2",
  versionWhen: null,
  item: item("R1", "not-started", { mockups: null, tests: null }),
  keptPrivate: true,
});
assert.match(prompt, /The PRD is private: never put its text in the repository/);
assert.match(prompt, /PRD: shop R1/);
console.log("prd-handover-step: ok");
