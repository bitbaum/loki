/**
 * R85 remainder and R108: no hardcoded model lists, signed-out only when
 * the tool said so, Cursor models from the CLI, compute providers not
 * Hetzner-only.
 *
 * Run: npx tsx scripts/test/r85-remainder.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { claudeAdapter } from "../../src/lib/agents/claude";
import { geminiAdapter } from "../../src/lib/agents/gemini";
import { cursorAdapter } from "../../src/lib/agents/cursor";
import { grokAdapter } from "../../src/lib/agents/grok";
import { hermesAdapter } from "../../src/lib/agents/hermes";
import { COMPUTE_PROVIDERS } from "../../src/lib/machines/provider-registry";
import { aiToolStatusOf } from "../../src/lib/status/model";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

check("no adapter ships a hardcoded model list", () => {
  for (const adapter of [claudeAdapter, geminiAdapter, cursorAdapter, grokAdapter, hermesAdapter]) {
    assert.equal(adapter.defaultModel, "", `${adapter.id} still has a default model`);
    assert.equal(adapter.modelSuggestions.length, 0, `${adapter.id} still lists models in code`);
  }
});

check("Cursor reads its models from the CLI, not from a list in cursor.ts", () => {
  const src = readFileSync("src/lib/agents/cursor.ts", "utf8");
  assert.match(src, /readCliModelCatalog/);
  assert.doesNotMatch(src, /gpt-5\.4|claude-sonnet-4/);
  assert.equal(typeof cursorAdapter.readModelCatalog, "function");
});

check("Claude and Gemini read their models from the CLI", () => {
  assert.equal(typeof claudeAdapter.readModelCatalog, "function");
  assert.equal(typeof geminiAdapter.readModelCatalog, "function");
});

check("a missing login is unknown until the tool says it is signed out", () => {
  const tool = {
    id: "claude",
    label: "Claude Code",
    installed: true,
    auth: "none" as const,
    healthy: false,
  };
  assert.equal(aiToolStatusOf(tool).state, "unknown");
  assert.equal(
    aiToolStatusOf({ ...tool, probe: { ok: false, detail: "weekly limit reached" } }).state,
    "unknown",
  );
});

check("compute providers are not Hetzner-only", () => {
  assert.ok(COMPUTE_PROVIDERS.some((p) => p.id === "hetzner"));
  assert.ok(COMPUTE_PROVIDERS.some((p) => p.id === "own"));
  assert.ok(COMPUTE_PROVIDERS.length >= 2);
});

check("no hardcoded gpt-5.4 launch default remains in the adapters", () => {
  for (const file of [
    "src/lib/agents/codex.ts",
    "src/lib/agents/cursor.ts",
    "src/lib/agents/grok.ts",
    "src/lib/agents/hermes.ts",
    "src/lib/agents/claude.ts",
    "src/lib/agents/gemini.ts",
  ]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /gpt-5\.4/);
  }
});

console.log(`r85-remainder: ${n} checks ok`);
