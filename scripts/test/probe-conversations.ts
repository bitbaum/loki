/**
 * A health check's chats are not the person's chats
 * (lib/loki/probe-conversations.ts).
 *
 * The loop check signs in as the owner and opens real threads; they sat in the
 * owner's rail under "Needs me first" (owner's QA, 2026-12-05).
 * Run: npx tsx scripts/test/probe-conversations.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PROBE_MARKER,
  PROBE_MARKERS,
  hasProbeMarker,
  isProbeConversation,
  withoutProbeConversations,
} from "@/lib/loki/probe-conversations";

// Both markers a check has written, wherever they sit and however they are cased.
assert.ok(isProbeConversation("[e2e-probe] pillars"));
assert.ok(isProbeConversation("[e2e-probe] loop"));
assert.ok(isProbeConversation("[loki-e2e] loop"));
assert.ok(isProbeConversation("Re: [E2E-Probe] loop"));
assert.ok(PROBE_MARKERS.includes(PROBE_MARKER));

// A person's chat is never taken for one — not even one ABOUT the check.
for (const title of ["Heidi: booking page", "Why did the e2e probe fail?", "loki e2e", "", null]) {
  assert.equal(isProbeConversation(title), false, `"${title}" was taken for a probe`);
}
assert.equal(hasProbeMarker(undefined), false);

// The list keeps its order and loses only the checks' threads.
const rows = [
  { id: "1", title: "Heidi: booking page" },
  { id: "2", title: "[e2e-probe] pillars" },
  { id: "3", title: "New chat" },
  { id: "4", title: "[loki-e2e] loop" },
];
assert.deepEqual(
  withoutProbeConversations(rows).map((r) => r.id),
  ["1", "3"],
);

// Applied where the list is made, so every reader (the rail, Recent, Loki's
// recap of your threads) gets the same list.
const query = readFileSync("src/db/queries/conversations.ts", "utf8");
const list = query.slice(query.indexOf("export async function listConversations"));
assert.match(
  list.slice(0, list.indexOf("export async function createConversation")),
  /withoutProbeConversations\(rows\)/,
  "listConversations no longer drops the health check's threads",
);

// The check writes the marker this file reads: one constant, not two.
const check = readFileSync("scripts/test/loki-loop-e2e.ts", "utf8");
assert.match(check, /const MARKER = PROBE_MARKER;/);
assert.ok(!/const MARKER = "\[/.test(check), "the loop check has a private marker again");

console.log("probe-conversations: ok");
