/**
 * R85 acceptance 8: a search of the code finds no hardcoded model default,
 * server IP or pinned version path from the findings list.
 * Run: npx tsx scripts/test/r85-full-sweep.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");

function rg(pattern: string, paths: string[]): string {
  try {
    return execFileSync("rg", ["-n", pattern, ...paths], {
      cwd: root,
      encoding: "utf8",
    });
  } catch (e) {
    const err = e as { status?: number; stdout?: string };
    if (err.status === 1) return "";
    throw e;
  }
}

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const adapters = [
  "src/lib/agents/codex.ts",
  "src/lib/agents/claude.ts",
  "src/lib/agents/gemini.ts",
  "src/lib/agents/cursor.ts",
  "src/lib/agents/grok.ts",
  "src/lib/agents/hermes.ts",
  "src/lib/agents/openclaw.ts",
];

check("adapters carry no hardcoded model default or stale list", () => {
  for (const file of adapters) {
    const text = readFileSync(join(root, file), "utf8");
    assert.doesNotMatch(text, /defaultModel:\s*"[^"]+"/, file);
    assert.doesNotMatch(text, /gpt-5\.4|codex-4|grok-3|claude-sonnet-4/, file);
  }
});

check("launch code has no pinned Node or Homebrew path", () => {
  const hits = rg("v22\\.22\\.0|linuxbrew", ["src", "desktop/src"]);
  assert.equal(hits.trim(), "");
});

check("app source does not hardcode the server IP as a value", () => {
  const hits = rg("167\\.233\\.22\\.31", [
    "src/lib/site-domain.ts",
    "src/config/flags.ts",
    "src/lib/public-fetch.ts",
  ]);
  assert.equal(hits.trim(), "");
});

check("the runner passes the chosen base into the worktree", () => {
  const poller = readFileSync(join(root, "desktop/src/main/poller.ts"), "utf8");
  assert.match(poller, /ensureWorktreeWorkspace\([^)]*baseBranch/);
  assert.match(poller, /baseBranch/);
});

check("there is one quota matcher covering weekly limit", () => {
  const text = readFileSync(join(root, "src/lib/agent-resolution.ts"), "utf8");
  assert.match(text, /weekly\\s\*limit/);
  const copies = rg("quota\\|rate\\.\\?limit\\|429", ["src/lib", "src/components"]);
  // The shared matcher is the one producer; other files import it.
  assert.ok(copies.split("\n").filter(Boolean).length <= 2, copies);
});

console.log(`r85-full-sweep: ${n} checks passed`);
