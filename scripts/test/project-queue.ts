import assert from "node:assert/strict";
import { firstLineOf, removeFromQueue, runFirst } from "../../src/lib/project-queue";

// A change names the item, so it still means the same thing after the queue
// moved on the server.
assert.deepEqual(removeFromQueue(["a", "b", "a"], "a"), ["b", "a"], "one copy only");
assert.deepEqual(removeFromQueue(["b"], "a"), ["b"], "already started: nothing to take out");
assert.deepEqual(runFirst(["a", "b", "c"], "c"), ["c", "a", "b"]);
assert.deepEqual(runFirst(["a", "b"], "c"), ["a", "b"], "a started item is never queued again");

assert.equal(firstLineOf("\n## Fix the menu\nDetails"), "Fix the menu");
assert.equal(firstLineOf("  \n"), "Queued work");

console.log("project-queue: all checks passed");
