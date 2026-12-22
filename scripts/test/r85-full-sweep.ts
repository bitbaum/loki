/**
 * R85 acceptance 8: a search of the code finds no hardcoded model default,
 * server IP or pinned version path from the findings list.
 * Run: npx tsx scripts/test/r85-full-sweep.ts
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");

function walk(dir: string, files: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, files);
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) files.push(path);
  }
  return files;
}

function search(pattern: string, paths: string[]): string {
  const re = new RegExp(pattern);
  const hits: string[] = [];
  for (const rel of paths) {
    const abs = join(root, rel);
    const files = statSync(abs).isDirectory() ? walk(abs) : [abs];
    for (const file of files) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (re.test(line)) hits.push(`${file.slice(root.length + 1)}:${i + 1}:${line}`);
      });
    }
  }
  return hits.join("\n");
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
  const hits = search("v22\\.22\\.0|linuxbrew", ["src", "desktop/src"]);
  assert.equal(hits.trim(), "");
});

check("app source does not hardcode the server IP as a value", () => {
  const hits = search("167\\.233\\.22\\.31", [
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
  const copies = search("QUOTA_ISSUE_RE\\s*=", ["src/lib", "src/components"]);
  assert.equal(copies.split("\n").filter(Boolean).length, 1, copies);
});

console.log(`r85-full-sweep: ${n} checks passed`);
