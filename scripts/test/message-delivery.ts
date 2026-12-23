/**
 * A message to a session: sent, delivered, picked up, or not (R43). A 200 from
 * the server alone is never "delivered"; the session's own screen says so.
 *
 * Run: npx tsx scripts/test/message-delivery.ts
 */
import { deriveDispatchLiveStatus } from "@/lib/dispatch-status";
import { noteDelivery } from "@/lib/message-delivery";
import assert from "node:assert/strict";
import { deliveryOf, deliveryWords, NO_ANSWER_MS } from "@/lib/message-delivery";

const T = 1_000_000;
const idle = { text: "Fix the header, please", at: T, busy: false };
const busy = { ...idle, busy: true };
const echo = { at: T + 200, text: "\u001b[2K> Fix the \u001b[1mheader\u001b[0m, please" };

assert.equal(deliveryOf(idle, [], T + 1_000, true), "sent");
assert.equal(deliveryOf(idle, [echo], T + 1_000, true), "delivered");
assert.equal(
  deliveryOf(idle, [echo, { at: T + 4_000, text: "Working" }], T + 4_500, true),
  "picked-up",
);
assert.equal(deliveryOf(idle, [], T + NO_ANSWER_MS, true), "not-delivered");
// Output from before the send proves nothing.
assert.equal(deliveryOf(idle, [{ ...echo, at: T - 1 }], T + 1_000, true), "sent");
// Nobody was watching: neither delivered nor refused.
assert.equal(deliveryOf(idle, [], T + NO_ANSWER_MS, false), "unconfirmed");

// An agent at work prints anyway: only its own words on the screen count.
const noise = { at: T + 500, text: "Reading files" };
assert.equal(deliveryOf(busy, [noise], T + 60_000, true), "sent");
assert.equal(deliveryOf(busy, [noise, echo], T + 1_000, true), "delivered");
assert.equal(
  deliveryOf(busy, [{ at: T + 1, text: "[Pasted text #1 +4 lines]" }], T + 9, true),
  "delivered",
);
assert.match(deliveryWords("delivered", true, "Codex"), /when this turn ends/);
assert.doesNotMatch(deliveryWords("sent", false, "Codex"), /delivered/i);

// A note from the PRD page: "sent" until the machine's record says more (R43).
const note = (cmd: Parameters<typeof deriveDispatchLiveStatus>[0], executed: boolean) =>
  noteDelivery({ ...deriveDispatchLiveStatus(cmd), executed });
const t0 = "2026-12-21T10:00:00Z";
assert.equal(noteDelivery(null).state, "sent");
assert.equal(note({ claimedAt: null, executedAt: null, result: null }, false).state, "sent");
assert.equal(note({ claimedAt: t0, executedAt: null, result: null }, false).state, "sent");
assert.equal(
  note({ claimedAt: t0, executedAt: t0, result: { ok: true } }, true).state,
  "delivered",
);
assert.equal(
  note(
    {
      claimedAt: t0,
      executedAt: t0,
      result: { ok: true },
      run: { state: "running", outcome: null },
    },
    true,
  ).state,
  "picked-up",
);
assert.equal(
  note({ claimedAt: t0, executedAt: t0, result: { ok: true, verified: false } }, true).state,
  "unconfirmed",
);
const refused = note(
  { claimedAt: t0, executedAt: t0, result: { ok: false, error: "no such tab." } },
  true,
);
assert.equal(refused.words, "Not delivered: no such tab.");

console.log("message-delivery: ok");
