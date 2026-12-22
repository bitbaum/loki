// Compute session titles: the tab and the label are often the same words.
import assert from "node:assert/strict";
import { sessionDisplayName } from "../../src/lib/machines/session-display-name";

assert.equal(sessionDisplayName("loki", null), "Loki");
assert.equal(sessionDisplayName("loki", "Redesign"), "Loki · Redesign");
assert.equal(
  sessionDisplayName("loki live-site change", "loki live-site change"),
  "loki live-site change",
);
assert.equal(
  sessionDisplayName(
    "Automated incident dispatch from bitbaum's monitoring (incl…",
    "Automated incident dispatch from bitbaum's monitoring (incl…",
  ),
  "Automated incident dispatch from bitbaum's monitoring (incl…",
);
assert.equal(sessionDisplayName("loki", "loki"), "Loki");
assert.equal(sessionDisplayName("loki", "Loki"), "Loki");
console.log("session-display-name: ok");
