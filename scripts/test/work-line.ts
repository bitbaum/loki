/**
 * One sentence for what is running, shared by Inbox, Compute and Activity.
 * Run: npx tsx scripts/test/work-line.ts
 */
import assert from "node:assert/strict";
import { workLine } from "../../src/lib/status/work-line";
import type { Status } from "../../src/lib/status/model";

const empty: Status = {
  machines: [],
  readAt: "2026-12-21T19:00:00.000Z",
  viewer: "owner",
};

assert.equal(workLine(null).text, "The builder has not reported yet.");
assert.equal(workLine(empty).builderOffline, true);
assert.doesNotMatch(workLine(empty).text, /T\d{2}:/, "offline time is a clock, never an ISO stamp");

console.log("work-line: 3 checks");
