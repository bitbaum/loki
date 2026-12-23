import assert from "node:assert/strict";
import { codexAdapter } from "@/lib/agents/codex";
import { cursorAdapter } from "@/lib/agents/cursor";
import { geminiAdapter } from "@/lib/agents/gemini";
import { grokAdapter } from "@/lib/agents/grok";
import { addTrustedGrokFolder } from "../../desktop/src/main/grok-prep";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { modelForTool, parseCliModelList } from "@/lib/agents/model-catalog";
import {
  buildAgentOptionLaunchCommand,
  sanitizeAgentId,
  type AgentOption,
} from "@/lib/agent-registry";

const cursor = cursorAdapter.buildLaunchCommand({ dir: "/tmp/project" });
assert.throws(() => sanitizeAgentId("unknown-agent"), /Unknown agent/);
assert.throws(
  () => buildAgentOptionLaunchCommand({ agent: "unknown-agent" as AgentOption }, "/tmp/project"),
  /Unknown agent/,
);
assert.match(cursor, /cursor-agent --trust --yolo$/);

const grok = grokAdapter.buildLaunchCommand({ dir: "/tmp/project" });
assert.match(grok, /grok --always-approve --no-alt-screen$/);
assert.deepEqual(
  parseCliModelList("Available models:\n  auto - Auto (default)\n  future-model - Future\n"),
  {
    models: ["auto", "future-model"],
    defaultModel: "auto",
  },
);
assert.equal(parseCliModelList("You are not authenticated.\nAvailable models:\n  - example"), null);

// A model stored for another AI tool never reaches this one (R34).
{
  const list = { models: ["auto", "grok-9"], defaultModel: "auto" };
  assert.equal(modelForTool("grok-9", list), "grok-9");
  assert.equal(modelForTool("claude-opus-5-6", list), undefined);
  assert.equal(modelForTool("grok-9 && rm", null), undefined);
  assert.equal(modelForTool("grok-9", null, /^grok/i), "grok-9");
  assert.equal(modelForTool("opus", null, /^grok/i), undefined);
  assert.doesNotMatch(
    grokAdapter.buildLaunchCommand({ dir: "/tmp/project", model: "claude-opus-5-6" }),
    /--model/,
  );
}

// Resume: the root options before the subcommand, and a fresh session when
// the folder has none to continue.
const codexDir = mkdtempSync(join(tmpdir(), "loki-codex-models-"));
const originalCodexHome = process.env.CODEX_HOME;
process.env.CODEX_HOME = codexDir;
writeFileSync(join(codexDir, "config.toml"), 'model = "configured-model"\n');
writeFileSync(
  join(codexDir, "models_cache.json"),
  JSON.stringify({ models: [{ slug: "test-model", visibility: "list" }] }),
);
assert.doesNotMatch(codexAdapter.buildLaunchCommand({ dir: "/tmp/project" }), /--model/);
assert.doesNotMatch(
  codexAdapter.buildLaunchCommand({ dir: "/tmp/project", model: "stale-model" }),
  /--model/,
);
const codex = codexAdapter.buildLaunchCommand({ dir: "/tmp/project", model: "test-model" });
assert.match(codex, /&& codex --model 'test-model' --no-alt-screen$/);
const resumed = codexAdapter.buildLaunchCommand({
  dir: "/tmp/project",
  model: "test-model",
  resumeLatest: true,
});
assert.match(
  resumed,
  /&& codex --model 'test-model' --no-alt-screen resume --last \|\| codex --model 'test-model' --no-alt-screen$/,
);
if (originalCodexHome === undefined) delete process.env.CODEX_HOME;
else process.env.CODEX_HOME = originalCodexHome;
rmSync(codexDir, { recursive: true, force: true });

const added = addTrustedGrokFolder("", "/tmp/project", 123);
assert.match(added, /\[folders\."\/tmp\/project"\]\ntrusted = true\ndecided_at = 123/);

const upgraded = addTrustedGrokFolder(
  '[folders."/tmp/project"]\ntrusted = false\ndecided_at = 1\n',
  "/tmp/project",
  123,
);
assert.match(upgraded, /trusted = true/);
assert.doesNotMatch(upgraded, /trusted = false/);

assert.equal(addTrustedGrokFolder(added, "/tmp/project", 456), added, "already trusted is stable");

console.log("✓ unattended agent launch preparation");

// Gemini 0.65 stopped at "Allow execution of [Shell]?" on Substrata (2026-10-21).
const geminiBinDir = mkdtempSync(join(tmpdir(), "loki-gemini-"));
const originalPath = process.env.PATH;
process.env.PATH = geminiBinDir;
writeFileSync(join(geminiBinDir, "gemini"), '#!/bin/sh\necho "--skip-trust --approval-mode"\n', {
  mode: 0o755,
});
assert.match(
  geminiAdapter.buildLaunchCommand({ dir: "/tmp/project" }),
  /gemini --skip-trust --approval-mode=yolo$/,
);
writeFileSync(join(geminiBinDir, "gemini"), '#!/bin/sh\necho "--yolo"\n', { mode: 0o755 });
assert.match(geminiAdapter.buildLaunchCommand({ dir: "/tmp/project" }), /gemini --yolo$/);
writeFileSync(join(geminiBinDir, "gemini"), '#!/bin/sh\necho "no supported flags"\n', {
  mode: 0o755,
});
assert.throws(
  () => geminiAdapter.buildLaunchCommand({ dir: "/tmp/project" }),
  /unattended approval mode/,
);
process.env.PATH = originalPath;
rmSync(geminiBinDir, { recursive: true, force: true });
console.log("✓ gemini launches with auto-approve");
