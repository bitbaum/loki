/**
 * Mission and vision written for the owner stay a proposal (R9.1): shown as
 * one, and not told to an AI tool, until the owner confirms them.
 *
 * Run: npx tsx scripts/test/project-field-provenance.ts
 */
import assert from "node:assert/strict";
import { SOURCE_LOKI_UI } from "../../src/lib/constants";
import { staleFields } from "../../src/lib/context-packet/stale-fields";
import { operatorAddedContextLines } from "../../src/lib/project-custom-context";
import {
  isProposalKey,
  memberProposal,
  memberSource,
  proposalKey,
  unconfirmedValue,
} from "../../src/lib/project-proposals";
import { factReachesAgent, SOURCE_MODEL, SOURCE_ORANGECAT } from "../../src/lib/project-signals";

const value = "Bread from the village, every day.";

for (const [source, by] of [
  [SOURCE_MODEL, "Loki"],
  [SOURCE_ORANGECAT, "OrangeCat"],
] as const) {
  assert.equal(factReachesAgent(value, source), false, `${by}'s words are not told as a fact`);
  assert.deepEqual(unconfirmedValue("mission", { mission: { value, source } }), {
    value,
    by,
    storedAs: "mission",
  });
}
assert.equal(factReachesAgent(value, SOURCE_LOKI_UI), true, "confirmed is a fact");
assert.equal(unconfirmedValue("mission", { mission: { value, source: SOURCE_LOKI_UI } }), null);
assert.equal(unconfirmedValue("mission", { mission: { value, source: null } }), null);
assert.equal(
  unconfirmedValue("tech_stack", { tech_stack: { value, source: SOURCE_MODEL } }),
  null,
  "only the mission and the vision wait for a yes",
);

// A member's words wait beside the owner's and never replace them.
const key = proposalKey("vision");
const meta = {
  vision: { value: "The owner's own.", source: SOURCE_LOKI_UI },
  [key]: { value, source: memberSource("Ada") },
};
assert.deepEqual(memberProposal("vision", meta), { value, by: "Ada", storedAs: key });
assert.equal(unconfirmedValue("vision", meta), null);
assert.equal(memberProposal("mission", meta), null);
assert.equal(memberSource("  "), "member:A member");
assert.equal(isProposalKey(key), true);
assert.equal(isProposalKey("proposed_budget"), false, "a field of the owner's own stays one");

// Nor do they slip to an AI tool, or into the stale list, as a field of its own.
assert.deepEqual(operatorAddedContextLines({ [key]: value }), []);
const old = "2020-01-01T00:00:00Z";
assert.deepEqual(staleFields({ [key]: { value, updatedAt: old } }), []);

console.log("✓ project field provenance");
