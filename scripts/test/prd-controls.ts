// The words the PRD page's controls send (lib/prd/controls; redesign PRD
// 0A.5, R5.3). Pure.
import assert from "node:assert/strict";
import { PRD_NOTE_MAX, STOP_NOTE, canControl, ownerNote } from "../../src/lib/prd/controls";

// A note is said to be the owner's, and is kept as written.
assert.equal(
  ownerNote("  Skip R3 for now.  "),
  "A note from the owner about this build. Read it before your next step and follow it:\n\nSkip R3 for now.",
);
// It fits the route's limit with the words around it.
assert.ok(ownerNote("x".repeat(10_000)).length <= 4000);
assert.ok(ownerNote("x".repeat(10_000)).endsWith("x".repeat(50)));
assert.equal(PRD_NOTE_MAX, 3000);

// Stopping is the session's own act: after its step, committed, with its handoff.
assert.match(STOP_NOTE, /Finish the step you are on, commit it, write your handoff/);
assert.match(STOP_NOTE, /Do not start another item\.$/);
assert.ok(STOP_NOTE.length <= 4000);

// Anything but an ended session can be sent words.
assert.equal(canControl("working"), true);
assert.equal(canControl("idle"), true);
assert.equal(canControl("held"), true);
assert.equal(canControl("ended"), false);
console.log("prd-controls: ok");
