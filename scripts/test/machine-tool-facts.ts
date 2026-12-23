// What an opened machine says about one AI tool (lib/machines/tool-facts;
// redesign PRD 7.2): what pays, and its last real answer. Pure.
import assert from "node:assert/strict";
import { toolChecked, toolFactsLine, toolPaidBy } from "../../src/lib/machines/tool-facts";

const when = (iso: string) => `at ${iso.slice(11, 16)}`;
const entry = (over: Record<string, unknown> = {}) => ({
  installed: true,
  auth: "login" as const,
  probe: { ok: true, at: "2026-12-10T06:20:00Z", detail: "" },
  ...over,
});

// What pays is how the tool is signed in on that machine.
assert.equal(toolPaidBy(entry()), "Subscription");
assert.equal(toolPaidBy(entry({ auth: "key" })), "Your own key");
// Not signed in, not installed, or not reported: not said.
assert.equal(toolPaidBy(entry({ auth: "none" })), null);
assert.equal(toolPaidBy(entry({ installed: false })), null);
assert.equal(toolPaidBy(null), null);

// The last real answer, with the call's own time; a failed call says so.
assert.equal(toolChecked(entry(), when), "Answered at 06:20");
assert.equal(
  toolChecked(entry({ probe: { ok: false, at: "2026-12-10T06:34:00Z", detail: "401" } }), when),
  "Did not answer at 06:34",
);
assert.equal(
  toolChecked(
    entry({
      probe: {
        ok: false,
        at: "2026-12-10T06:34:00Z",
        detail: "command now runs a different tool",
      },
    }),
    when,
  ),
  "Did not answer at 06:34 · command now runs a different tool",
);
// Never checked, or a time that cannot be read: said as that, never as an answer.
assert.equal(toolChecked(entry({ probe: null }), when), "Not checked yet");
assert.equal(
  toolChecked(entry({ probe: { ok: true, at: "soon", detail: "" } }), when),
  "Not checked yet",
);
assert.equal(toolChecked(null, when), "Not checked yet");

assert.equal(toolFactsLine(entry(), when), "Subscription · Answered at 06:20");
assert.equal(
  toolFactsLine(entry({ auth: "none", probe: null }), when),
  "Paid by and last answer: not checked yet",
);
assert.equal(
  toolFactsLine(entry({ auth: "none" }), when),
  "Paid by: not checked yet · Answered at 06:20",
);
console.log("machine-tool-facts: ok");
