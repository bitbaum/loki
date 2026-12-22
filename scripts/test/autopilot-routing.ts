/**
 * R93, R86, R89: routing, budget advice, Grok never automatic.
 * Run: npx tsx scripts/test/autopilot-routing.ts
 */
import assert from "node:assert/strict";
import { profileJob, routeJob, unknownQuota } from "../../src/lib/autopilot-routing";
import { budgetAdvice } from "../../src/lib/budget-advice";
import {
  EMPTY_SWITCH_POLICY,
  maySwitchAutomatically,
  toolOnAfterInstall,
} from "../../src/lib/switch-policy";
import { permissionLevelOf } from "../../src/lib/permission-level";
import type { Candidate } from "../../src/lib/auto-mode/router";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const NOW = Date.parse("2026-12-21T15:31:00Z");
const RESET = Date.parse("2026-12-26T22:20:00Z");

const candidate = (
  over: Partial<Candidate> & Pick<Candidate, "aiTool" | "model" | "effort">,
): Candidate => ({
  lab: over.aiTool,
  machine: "Loki Cloud",
  installed: true,
  signedIn: true,
  paidBy: "subscription",
  quota: {
    remaining: 0.22,
    resetsAt: RESET,
    out: false,
    source: "codex rollout",
    readAt: NOW,
  },
  contextWindow: 200_000,
  strength: 0.5,
  ...over,
});

check("a mechanical cleanup is mechanical; a concurrency bug is hard", () => {
  assert.equal(profileJob("Hunt hardcoded and stale values").workClass, "mechanical");
  assert.equal(profileJob("Fix the concurrency race in the runner").workClass, "hard");
});

check("routing picks a cheaper model for mechanical work when quota is scarce", () => {
  const decision = routeJob({
    itemId: "R85",
    text: "Hunt hardcoded and stale values",
    candidates: [
      candidate({ aiTool: "codex", model: "gpt-6.2-sol", effort: "medium", strength: 1 }),
      candidate({ aiTool: "codex", model: "gpt-6.1-terra", effort: "low", strength: 0.3 }),
    ],
    policy: { ...EMPTY_SWITCH_POLICY, tools: { codex: "automatic" } },
    now: NOW,
  });
  assert.equal(decision.chosen?.model, "gpt-6.1-terra");
  assert.match(decision.reason, /mechanical/);
  assert.match(decision.reason, /22%/);
});

check("Grok is never chosen automatically", () => {
  assert.equal(maySwitchAutomatically(EMPTY_SWITCH_POLICY, { tool: "grok" }), false);
  assert.equal(
    maySwitchAutomatically(
      { ...EMPTY_SWITCH_POLICY, tools: { grok: "automatic" } },
      { tool: "grok" },
    ),
    false,
  );
  const decision = routeJob({
    itemId: "x",
    text: "routine edit",
    candidates: [candidate({ aiTool: "grok", model: "grok-4", effort: "medium", strength: 0.6 })],
    policy: { ...EMPTY_SWITCH_POLICY, tools: { grok: "automatic" } },
    now: NOW,
  });
  assert.equal(decision.needsApproval, true);
  assert.match(decision.approvalReason ?? "", /never chosen automatically/);
});

check("an installer never turns a tool on", () => {
  assert.equal(toolOnAfterInstall(false), false);
  assert.equal(toolOnAfterInstall(true), true);
});

check("budget advice uses the real share and reset, and unknown is not plenty", () => {
  const warn = budgetAdvice(
    {
      tool: "Codex",
      model: "gpt-6.2-sol",
      remaining: 0.22,
      resetsAt: RESET,
      readAt: NOW,
      source: "codex rollout",
    },
    NOW,
    { model: "gpt-6.1-terra", effort: "low" },
  );
  assert.equal(warn.kind, "warn");
  assert.match(warn.line, /22%/);
  assert.match(warn.line, /terra/i);
  const unknown = budgetAdvice(null, NOW, null);
  assert.equal(unknown.kind, "unknown");
  const comfortable = budgetAdvice(
    {
      tool: "Codex",
      model: null,
      remaining: 0.8,
      resetsAt: RESET,
      readAt: NOW,
      source: "codex rollout",
    },
    NOW,
    { model: "gpt-6.1-terra", effort: "low" },
  );
  assert.equal(comfortable.kind, "none");
});

check("unknown quota is never treated as plenty", () => {
  const q = unknownQuota("never read", NOW);
  assert.equal(q.remaining, null);
});

check("Full Access is red; Ask first is green; unread is unknown", () => {
  assert.equal(permissionLevelOf("Full Access"), "red");
  assert.equal(permissionLevelOf("Ask first"), "green");
  assert.equal(permissionLevelOf(null), "unknown");
});

console.log(`autopilot-routing: ${n} checks ok`);
