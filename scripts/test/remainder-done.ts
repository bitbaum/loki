/**
 * Remainder acceptance fixtures: quota reading, routing learning, session
 * snapshot copy, product swap, PRD wrong-base flag, budget replay.
 * Run: npx tsx scripts/test/remainder-done.ts
 */
import assert from "node:assert/strict";
import { quotaFromText } from "../../src/lib/quota-reading";
import { evidenceFrom } from "../../src/lib/routing-outcomes";
import { sessionEndReason } from "../../src/lib/session-end";
import { swapGrowthTracker } from "../../src/lib/product-swap";
import { statusOf } from "../../src/lib/prd/status";
import { budgetAdvice } from "../../src/lib/budget-advice";
import { routeJob } from "../../src/lib/autopilot-routing";
import { EMPTY_SWITCH_POLICY } from "../../src/lib/switch-policy";
import type { Candidate } from "../../src/lib/auto-mode/router";
import type { PrdItem } from "../../src/lib/prd/parse";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const NOW = Date.parse("2026-12-21T15:22:00Z");
const RESET = Date.parse("2026-12-26T22:20:00Z");

check("quota from tool output reads share left and out-of-limit", () => {
  const left = quotaFromText("22% left, reset Sat 26 Dec 23:20", "codex", NOW);
  assert.equal(left.remaining, 0.22);
  const out = quotaFromText("weekly limit reached", "claude", NOW);
  assert.equal(out.out, true);
  assert.equal(out.remaining, 0);
  const unknown = quotaFromText(null, "codex", NOW);
  assert.equal(unknown.remaining, null);
  const named = quotaFromText("out of limit, resets Dec 24", "claude", NOW);
  assert.ok(named.resetsAt);
  assert.notEqual(new Date(named.resetsAt!).toISOString(), "2001-12-24T00:00:00.000Z");
  assert.equal(new Date(named.resetsAt!).getUTCFullYear(), 2026);
});

check("earlier results become evidence for the model, at any effort", () => {
  const evidence = evidenceFrom([
    { workClass: "mechanical", aiTool: "codex", model: "terra", results: 4, passed: 3 },
    { workClass: "unheard-of", aiTool: "codex", model: "terra", results: 4, passed: 4 },
    { workClass: "hard", aiTool: "codex", model: null, results: 4, passed: 4 },
  ]);
  assert.deepEqual(evidence, [
    {
      aiTool: "codex",
      model: "terra",
      effort: null,
      workClass: "mechanical",
      results: 4,
      passed: 0.75,
    },
  ]);
});

check("a stop names the snapshot only when the files were kept", () => {
  const kept = sessionEndReason({
    why: "closed",
    at: "2026-12-21T14:35:00Z",
    filesKept: true,
    snapshotDir: "/home/loki/.loki/snapshots/tab/1",
  });
  assert.match(kept, /copied to/);
  const failed = sessionEndReason({
    why: "closed",
    at: "2026-12-21T14:35:00Z",
    filesKept: false,
    snapshotFailed: "disk full",
  });
  assert.match(failed, /could not be snapshotted/);
  assert.doesNotMatch(failed, /copied to/);
});

check("Substrata swap growth is flagged from two readings", () => {
  const reading = (swapMb: number, source = "the whole service") => [
    { unit: "substrata-app", swapMb, source },
    { unit: "solon-app", swapMb: 50, source },
  ];
  const track = swapGrowthTracker();
  const hour = 60 * 60_000;
  assert.equal(track(reading(100), 0)[0]!.grewMb, undefined);
  const later = track(reading(900), 5 * hour);
  assert.equal(later[0]!.grewMb, 800);
  assert.equal(later[1]!.grewMb, undefined, "only the product that grew is named");
  // Steady at the new size: once the old reading leaves the window, no flag.
  assert.equal(track(reading(900), 12 * hour)[0]!.grewMb, undefined);
  // A whole service is not growth over one process of it.
  const mixed = swapGrowthTracker();
  mixed(reading(100, "/proc/1/status"), 0);
  assert.equal(mixed(reading(900), hour)[0]!.grewMb, undefined);
});

check("a PR against next is flagged with its base", () => {
  const item = {
    id: "R91",
    alsoKnownAs: [],
    title: "batch",
    phase: "0",
    sections: [],
    mockups: null,
    tests: null,
    stop: null,
    body: null,
  } as PrdItem;
  const status = statusOf(item, {
    pullRequests: [
      {
        number: 1885,
        title: "[R91] batch",
        branch: "cursor/r91",
        base: "next",
        state: "open",
        draft: false,
        mergeCommit: null,
        mergedAt: null,
      },
    ],
    sessions: [],
    walks: {},
    tests: {},
    batchBranch: "main",
    defaultBranch: "main",
    isLive: () => null,
  });
  assert.ok(status.chips.some((c) => /against next, not main/.test(c.label)));
});

check("21 Dec budget replay warns with share left and reset", () => {
  const advice = budgetAdvice(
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
  assert.equal(advice.kind, "warn");
  assert.match(advice.line, /22%/);
  assert.match(advice.line, /terra/i);
});

check("ask policy waits; Grok is never automatic even as the only tool", () => {
  const cand = (tool: string, model: string): Candidate => ({
    aiTool: tool,
    lab: tool,
    model,
    effort: "medium",
    machine: "Loki Cloud",
    installed: true,
    signedIn: true,
    paidBy: "subscription",
    quota: { remaining: 0.5, resetsAt: RESET, out: false, source: "test", readAt: NOW },
    contextWindow: 100_000,
    strength: 0.5,
  });
  const ask = routeJob({
    itemId: "R89",
    text: "routine edit",
    candidates: [cand("codex", "terra")],
    policy: EMPTY_SWITCH_POLICY,
    now: NOW,
  });
  assert.equal(ask.needsApproval, true);
  const grok = routeJob({
    itemId: "R89",
    text: "routine edit",
    candidates: [cand("grok", "grok-4")],
    policy: { ...EMPTY_SWITCH_POLICY, tools: { grok: "automatic" } },
    now: NOW,
  });
  assert.equal(grok.needsApproval, true);
});

console.log(`remainder-done: ${n} checks passed`);
