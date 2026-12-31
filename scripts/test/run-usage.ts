// Pure unit test: transcript usage collection + model pricing.
// No DB, no server — auto-discovered by scripts/test-unit.ts.
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeProjectSlug, collectClaudeUsage } from "../../src/lib/usage/claude-transcript-usage";
import { priceUsage } from "../../src/lib/usage/run-cost";

// --- claudeProjectSlug: dots AND slashes become dashes (worktree paths!) ---
assert.equal(claudeProjectSlug("/home/g/dev/app"), "-home-g-dev-app");
assert.equal(
  claudeProjectSlug("/home/g/dev/app/.claude/worktrees/x"),
  "-home-g-dev-app--claude-worktrees-x",
);
// Every non-alphanumeric becomes "-", as Claude Code does — "_" and "~" too.
// The old rule kept them and looked in folders that never exist.
assert.equal(claudeProjectSlug("/home/loki/dev/my_app"), "-home-loki-dev-my-app");
assert.equal(claudeProjectSlug("/w/solon~ab12cd34"), "-w-solon-ab12cd34");

// --- collectClaudeUsage over a fixture transcript ---
const home = fs.mkdtempSync(path.join(os.tmpdir(), "fc-usage-test-"));
const dir = "/home/g/dev/app/.claude/worktrees/x";
const projDir = path.join(home, ".claude", "projects", claudeProjectSlug(dir));
fs.mkdirSync(projDir, { recursive: true });

const T0 = Date.parse("2026-08-02T10:00:00Z");
const line = (offsetMs: number, msgId: string, model: string, usage: Record<string, number>) =>
  JSON.stringify({
    type: "assistant",
    uuid: `u-${msgId}-${offsetMs}`,
    timestamp: new Date(T0 + offsetMs).toISOString(),
    message: { id: msgId, model, usage },
  });

fs.writeFileSync(
  path.join(projDir, "session-a.jsonl"),
  [
    // Before the window — excluded.
    line(-60_000, "m0", "claude-opus-5-20260501", { input_tokens: 999, output_tokens: 999 }),
    // In window.
    line(10_000, "m1", "claude-opus-5-20260501", {
      input_tokens: 1000,
      output_tokens: 500,
      cache_read_input_tokens: 200_000,
      cache_creation_input_tokens: 4000,
    }),
    // Same message id repeated (multi-block turn) — must dedupe, not double.
    line(10_500, "m1", "claude-opus-5-20260501", {
      input_tokens: 1000,
      output_tokens: 500,
      cache_read_input_tokens: 200_000,
      cache_creation_input_tokens: 4000,
    }),
    // Second model in window, unknown to pricing.
    line(20_000, "m2", "future-model-x", { input_tokens: 100, output_tokens: 50 }),
    // Non-assistant line with usage-looking content — ignored.
    JSON.stringify({
      type: "user",
      timestamp: new Date(T0 + 21_000).toISOString(),
      message: { usage: { input_tokens: 5 } },
    }),
    // Malformed line — skipped without throwing.
    "{not json",
    // After the window — excluded.
    line(600_000, "m3", "claude-opus-5-20260501", { input_tokens: 777, output_tokens: 777 }),
  ].join("\n"),
);

const usage = collectClaudeUsage(dir, T0, T0 + 120_000, home);
assert.ok(usage, "usage should not be null");
assert.equal(usage.totals.input, 1100);
assert.equal(usage.totals.output, 550);
assert.equal(usage.totals.cacheRead, 200_000);
assert.equal(usage.totals.cacheWrite, 4000);
assert.equal(usage.messageCount, 2);
assert.deepEqual(usage.sessionIds, ["session-a"]);
assert.equal(Object.keys(usage.models).length, 2);

// Missing project dir → null (non-Claude agent), not a throw.
assert.equal(collectClaudeUsage("/nowhere/at/all", T0, T0 + 1000, home), null);

// --- pricing: the shared package's list, asked by the id the transcript has ---
// The expected figures are worked out here from what the vendor's page said on
// 2026-12-31, so this fails when the package's answer is not that. They are
// the dollars of a run, not a price per million: Loki types none of those.
const near = (got: number | null, want: number) =>
  assert.ok(got !== null && Math.abs(got - want) < 1e-9, `got ${got}, want ${want}`);

const priced = priceUsage(usage.models);
// Opus 5, dated: 1,000 in, 500 out, 200,000 read from the cache, 4,000 written.
near(priced.costUsd, 0.1425);
assert.deepEqual(priced.unpricedModels, ["future-model-x"]);

// The same tokens on the models Loki's own table had wrong until 2026-12-31.
const run = { input: 1000, output: 500, cacheRead: 200_000, cacheWrite: 4000 };
// Opus 5.6 was priced as Opus 5 ($0.1425): the page makes it $0.074.
near(priceUsage({ "claude-opus-5-6-20261201": run }).costUsd, 0.074);
// Sonnet 5.6 was priced at $3 and $15 ($0.0855): the page makes it $0.037.
near(priceUsage({ "claude-sonnet-5-6": run }).costUsd, 0.037);
// Fable 5.2 had no price in the table; with the window size a tool adds.
near(priceUsage({ "claude-fable-5-2[1m]": run }).costUsd, 0.108);
// Two models add up, and a newer one is not priced as its neighbour.
const mixed = priceUsage({ "claude-opus-5-6": run, "claude-opus-5-7": run });
near(mixed.costUsd, 0.074);
assert.deepEqual(mixed.unpricedModels, ["claude-opus-5-7"]);

// Nothing priced at all → null cost, not $0 (an honest "don't know").
const mystery = priceUsage({ mystery: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0 } });
assert.equal(mystery.costUsd, null);
assert.deepEqual(mystery.unpricedModels, ["mystery"]);
// A line without tokens names nobody.
assert.deepEqual(
  priceUsage({ unknown: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }).unpricedModels,
  [],
);

fs.rmSync(home, { recursive: true, force: true });
console.log("run-usage: all assertions passed");
