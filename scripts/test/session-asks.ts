/**
 * A session that asks its person something is said within two minutes (R39):
 * the runner speaks at once instead of at its next heartbeat, and a question
 * nobody answered is told once.
 *
 *   npx tsx scripts/test/session-asks.ts
 */
import assert from "node:assert/strict";
import { sanitizePaneSessionFacts, type PaneRecord } from "@/db/schema/runtime-snapshots";
import { noticeIsToldElsewhere } from "@/lib/inbox/subject";
import {
  ASKING_LOOK_MS,
  ASKING_TELL_MS,
  askingToTell,
  createAskingWatch,
} from "@/lib/session-waiting-events";

// ── The runner ──────────────────────────────────────────────────────────────
{
  const pushes: number[] = [];
  let now = 1_000_000;
  const start = now;
  const watch = createAskingWatch(() => pushes.push(now - start));
  const look = (reason: string | null) => {
    watch.look([{ tab: "Shop", reason }], now);
    now += ASKING_LOOK_MS;
  };
  for (let i = 0; i < 30; i++) look("question");
  assert.equal(pushes.length, 2, "once when it asks, once when nobody answered");
  assert.equal(pushes[0], ASKING_LOOK_MS);
  assert.ok(pushes[1]! >= ASKING_TELL_MS && pushes[1]! < ASKING_TELL_MS + ASKING_LOOK_MS);
  assert.ok(pushes[1]! + ASKING_LOOK_MS < 120_000, "well inside two minutes");
  assert.equal(watch.since("shop", "question"), start);
  assert.equal(watch.since("shop", "permission"), null);
  look(null);
  assert.equal(pushes.length, 3, "answered: it leaves the Inbox at once");
  look(null);
  assert.equal(pushes.length, 3);
}
// Seen in one look only, and waiting for its own checks: not questions.
{
  let pushed = 0;
  const watch = createAskingWatch(() => (pushed += 1));
  watch.look([{ tab: "a", reason: "dialog" }], 0);
  watch.look([{ tab: "a", reason: null }], ASKING_LOOK_MS);
  for (let i = 2; i < 12; i++) watch.look([{ tab: "a", reason: "ci" }], i * ASKING_LOOK_MS);
  assert.equal(pushed, 0);
}

// ── What is told ────────────────────────────────────────────────────────────
const at = Date.parse("2026-12-24T09:00:00Z");
const since = new Date(at - ASKING_TELL_MS).toISOString();
const pane = (over: Partial<PaneRecord>): PaneRecord => ({
  tab: "shop",
  paneIndex: 0,
  waiting: "question",
  waitingSince: since,
  ...over,
});
assert.equal(askingToTell([pane({})], at).length, 1);
assert.equal(askingToTell([pane({})], at - 1).length, 0, "the person may still be in front of it");
assert.equal(askingToTell([pane({ waiting: "limit" })], at).length, 0, "told by its AI tool");
assert.equal(askingToTell([pane({ waiting: "ci" })], at).length, 0);
assert.equal(askingToTell([pane({ waitingSince: undefined })], at).length, 0, "an older runner");
assert.equal(askingToTell([pane({ paneIndex: 1 })], at).length, 0);

// It arrives over the heartbeat, and only together with a question.
assert.equal(
  sanitizePaneSessionFacts({ waiting: "question", waitingSince: since }).waitingSince,
  since,
);
assert.equal(sanitizePaneSessionFacts({ waitingSince: since }).waitingSince, undefined);

// A plan build's reminder is not a second line beside the session that asks.
assert.equal(noticeIsToldElsewhere({ key: "prd-asks:run:1" }), true);
console.log("session-asks: ok");
