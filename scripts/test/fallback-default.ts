/**
 * Who takes over when an AI tool runs out, and whether anybody is asked:
 * Claude, Codex, Gemini by themselves, Grok Build only with a yes (G, 29 Dec
 * 2026). What somebody saved always wins over that.
 *
 * Run: npx tsx scripts/test/fallback-default.ts
 */
import assert from "node:assert/strict";
import { providerLabel } from "@/config/quota-alternatives";
import { engineStateLine } from "@/lib/agents/engine-state-line";
import { sessionEngineOrder } from "@/lib/agents/launch-registry";
import type { LaunchToolView } from "@/lib/agents/launch-tool-state";
import { parseProviderOrder } from "@/lib/provider-switch";
import {
  choseAutomatic,
  maySwitchAutomatically,
  parseSwitchPolicy,
  policyFromFleetSettings,
  policyIsSaved,
  presetOf,
  presetPolicy,
  storedSwitchPolicy,
} from "@/lib/switch-policy";

const names = (saved: string | null) =>
  sessionEngineOrder(parseProviderOrder(saved)).map(providerLabel);
const ORDER = ["Claude", "Codex", "Gemini", "Grok Build"];
assert.deepEqual(names(null), ORDER);
// An order saved before the names changed shows the new ones as it is.
assert.deepEqual(names("claude,codex,antigravity,grok"), ORDER);
assert.deepEqual(names("claude,codex,gemini,cursor,grok"), ORDER);
assert.deepEqual(names("gemini,claude"), ["Gemini", "Claude", "Codex", "Grok Build"]);

const order = sessionEngineOrder();
const unset = policyFromFleetSettings({});
assert.equal(policyIsSaved(unset, order), false);
assert.equal(presetOf(unset, order), "automatic");
for (const tool of ["claude", "codex", "gemini"]) {
  assert.ok(maySwitchAutomatically(unset, { tool }), `${tool} by itself`);
  assert.ok(!maySwitchAutomatically(unset, { tool, billed: true }), "nothing is spent unasked");
  assert.ok(!choseAutomatic(unset, { tool }), "a default is not a choice");
}
assert.ok(!maySwitchAutomatically(unset, { tool: "grok" }), "Grok Build asks");
assert.ok(!maySwitchAutomatically(unset, { machine: "cloud" }), "another machine asks");

// A saved "ask" holds, also one from when it was stored as nothing.
const ask = policyFromFleetSettings({
  switchPolicy: storedSwitchPolicy(presetPolicy("ask", order)),
});
const oldAsk = policyFromFleetSettings({ switchPolicy: { tools: {}, machines: {}, models: {} } });
for (const policy of [ask, oldAsk]) {
  assert.ok(policyIsSaved(policy, order));
  assert.equal(presetOf(policy, order), "ask");
  assert.ok(!maySwitchAutomatically(policy, { tool: "claude" }));
}
// Another setting saved in the same place is no answer to this question.
const mine = policyFromFleetSettings({
  switchPolicy: storedSwitchPolicy(parseSwitchPolicy({ onlyMine: true })),
});
assert.equal(policyIsSaved(mine, order), false);
const mineOff = policyFromFleetSettings({ switchPolicy: storedSwitchPolicy(unset) });
assert.equal(policyIsSaved(mineOff, order), false);
// A machine somebody set to ask is asked about, whatever the tool's default.
const cloudAsk = parseSwitchPolicy({ machines: { cloud: "ask" } });
assert.ok(!maySwitchAutomatically(cloudAsk, { tool: "claude", machine: "cloud" }));

// The state beside each name is the best of the machines that are on.
const tool = (state: string, reason: string, startable = false) =>
  ({ id: "claude", state, reason, startable }) as LaunchToolView;
const out = tool("out_of_limit", "Out of weekly limit, back Thu 7 Jan 07:00.");
assert.equal(engineStateLine([{ online: true, tools: [out] }], "claude")?.line, out.reason);
const two = [
  { online: true, tools: [out] },
  { online: true, tools: [tool("ready", "Ready.", true)] },
];
assert.equal(engineStateLine(two, "claude")?.line, "Ready");
assert.equal(engineStateLine([{ online: false, tools: [out] }], "claude"), null);
console.log("fallback-default: ok");
