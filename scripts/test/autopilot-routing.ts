/**
 * R93, R86, R89: routing, budget advice, Grok never automatic.
 * Run: npx tsx scripts/test/autopilot-routing.ts
 */
import assert from "node:assert/strict";
import { evidenceWithFleet } from "../../src/lib/routing-outcomes";
import {
  candidatesFromInventory,
  profileJob,
  routeJob,
  routeNotes,
  unknownQuota,
} from "../../src/lib/autopilot-routing";
import { budgetAdvice } from "../../src/lib/budget-advice";
import { EMPTY_SWITCH_POLICY, maySwitchAutomatically } from "../../src/lib/switch-policy";
import { aiToolsFromSettings } from "../../src/lib/machines/ai-tools-rules";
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

check("a job that failed goes to a stronger model, or thinks harder", () => {
  const sol = (effort: string) =>
    candidate({ aiTool: "codex", model: "gpt-6.2-sol", effort, strength: 1 });
  const terra = candidate({
    aiTool: "codex",
    model: "gpt-6.1-terra",
    effort: "medium",
    strength: 0.3,
  });
  const ask = (failedOn: { model: string; effort?: string }) =>
    routeJob({
      itemId: "R85",
      text: "Hunt hardcoded and stale values",
      candidates: [terra, sol("medium"), sol("high")],
      policy: { ...EMPTY_SWITCH_POLICY, tools: { codex: "automatic" } },
      now: NOW,
      failedOn,
    });
  const up = ask({ model: "gpt-6.1-terra" });
  assert.equal(up.chosen?.model, "gpt-6.2-sol");
  assert.match(up.reason, /after gpt-6\.1-terra failed at it/);
  const harder = ask({ model: "gpt-6.2-sol", effort: "medium" });
  assert.equal(`${harder.chosen?.model} ${harder.chosen?.effort}`, "gpt-6.2-sol high");
  // Nothing is stronger: an ordinary choice, and no claim that it was raised.
  assert.doesNotMatch(ask({ model: "gpt-6.2-sol", effort: "max" }).reason, /failed at it/);
  const notes = routeNotes(up)!;
  assert.match(notes.job, /^mechanical edit, little can break/);
  const plain = routeJob({
    itemId: "x",
    text: "Fix a typo",
    candidates: [terra, sol("medium")],
    policy: { ...EMPTY_SWITCH_POLICY, tools: { codex: "automatic" } },
    now: NOW,
  });
  assert.deepEqual(routeNotes(plain)?.others, [
    { model: "gpt-6.2-sol", why: "not as fitting for this kind of work" },
  ]);
});

check("everyone's results count only where the account has too few of its own", () => {
  const count = (model: string, results: number, passed: number) => ({
    workClass: "routine",
    aiTool: "codex",
    model,
    results,
    passed,
  });
  const read = evidenceWithFleet(
    [count("a", 10, 9), count("b", 2, 0)],
    [count("a", 100, 10), count("b", 100, 80)],
  );
  const first = (model: string) => read.find((e) => e.model === model)?.passed;
  assert.equal(first("a"), 0.9);
  assert.equal(first("b"), 0.8);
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

check("a tool that waits for a choice is off until the person turns it on", () => {
  assert.ok(!aiToolsFromSettings(null).includes("grok"));
  assert.ok(!aiToolsFromSettings({ aiTools: { claude: false } }).includes("claude"));
  assert.ok(aiToolsFromSettings({ aiTools: { grok: true } }).includes("grok"));
});

check("a tool that is off, or bills by the use, is not chosen", () => {
  const job = {
    itemId: "x",
    text: "routine edit",
    policy: { ...EMPTY_SWITCH_POLICY, tools: { codex: "automatic" as const } },
    now: NOW,
  };
  const codex = (over: object) =>
    candidatesFromInventory(
      [{ id: "codex", installed: true, auth: "login", healthy: true, models: ["gpt-x"], ...over }],
      "Loki Cloud",
      NOW,
    );
  assert.equal(routeJob({ ...job, candidates: codex({}) }).chosen?.model, "gpt-x");
  assert.equal(routeJob({ ...job, candidates: codex({}), off: ["codex"] }).chosen, null);
  const keyed = codex({ auth: "key", authVia: "OPENAI_API_KEY" });
  assert.equal(keyed[0]?.paidBy, "own_key");
  assert.equal(routeJob({ ...job, candidates: keyed }).chosen, null);
  const token = codex({ auth: "key", authVia: "CLAUDE_CODE_OAUTH_TOKEN" });
  assert.equal(token[0]?.paidBy, "subscription", "a plan's own token is a plan");
});

check("what bills by the use is never automatic", () => {
  const policy = { ...EMPTY_SWITCH_POLICY, tools: { codex: "automatic" as const } };
  assert.equal(maySwitchAutomatically(policy, { tool: "codex" }), true);
  assert.equal(maySwitchAutomatically(policy, { tool: "codex", billed: true }), false);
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
