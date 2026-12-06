/**
 * Which open tabs a caller is told about: a person's session sees every tab,
 * a token caller sees agent tabs only.
 *
 * Calls `visibleOpenTabs` (lib/shell-session.ts) with made-up tab names.
 * Run: npx tsx scripts/test/open-tabs-visibility.ts
 */
import assert from "node:assert/strict";
import { isShellTab, shellTabFromHex, visibleOpenTabs } from "@/lib/shell-session";

let passed = 0;
function check(label: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

const shellA = shellTabFromHex("0000abcd");
const shellB = "loki-shell-0000FFFF";
const tabs = ["loki", shellA, "fake-project", shellB, "loki-shell-notes", "shell"];
assert.equal(isShellTab(shellA), true);
assert.equal(isShellTab(shellB), true);

check("a token caller gets the agent tabs and no shell tab", () => {
  assert.deepEqual(visibleOpenTabs(tabs, "token"), [
    "loki",
    "fake-project",
    "loki-shell-notes",
    "shell",
  ]);
  assert.deepEqual(visibleOpenTabs([shellA, shellB], "token"), []);
});

check("a person's session gets every tab, in order", () => {
  assert.deepEqual(visibleOpenTabs(tabs, "session"), tabs);
});

check("an empty list stays empty, and the input is not changed", () => {
  assert.deepEqual(visibleOpenTabs([], "token"), []);
  assert.deepEqual(visibleOpenTabs([], "session"), []);
  const input = [shellA, "loki"];
  const out = visibleOpenTabs(input, "session");
  out.push("added-by-the-caller");
  assert.deepEqual(input, [shellA, "loki"]);
  visibleOpenTabs(input, "token");
  assert.deepEqual(input, [shellA, "loki"]);
});

console.log(`\nopen tabs visibility: ${passed} checks passed`);
