/**
 * An AI tool's own list, read off its screen and answered (R57, R58, R86).
 * The screens are Codex 0.174.0's own, taken on 23 Dec 2026.
 */
import assert from "node:assert/strict";
import { commandOfKind } from "@/config/agent-commands";
import { menuEntry, menuKeys, profileLevel, toolMenu } from "@/lib/tool-menu";
import { levelChanges } from "@/lib/session-level-change";

const models = toolMenu(`• Done.

  Select Model and Effort
  1. GPT-6.3-Astra          Our most capable and intuitive model.
› 2. GPT-6.2-Sol (current)  Fast, go-to model for coding and everyday work.
  3. GPT-6.2-Astra          Previous generation model for complex coding.
  4. GPT-6.1 Terra          Efficient model that excels at visual understanding.
  ↓
  enter select · esc back`)!;
assert.equal(models.title, "Select Model and Effort");
assert.deepEqual(
  models.entries.map((e) => [e.title, e.current]),
  [
    ["GPT-6.3-Astra", false],
    ["GPT-6.2-Sol", true],
    ["GPT-6.2-Astra", false],
    ["GPT-6.1 Terra", false],
  ],
);
assert.equal(models.entries[0]!.detail, "Our most capable and intuitive model.");
assert.equal(models.more, true);
assert.equal(menuEntry(models, "gpt-6.1-terra"), 3);
assert.equal(menuEntry(models, "gpt-6.2"), -1, "a part of a name is not that model");
assert.deepEqual(menuKeys(models, 3), ["4"]);

// The last step says "s session": Enter or a number would change the default
// of every session on the machine.
const effort = toolMenu(`  Select Reasoning Level for GPT-6.2-Astra
  1. Low (default)    Fast responses with lighter reasoning
› 2. Medium           Balances speed and reasoning depth for everyday tasks
  3. High             Greater reasoning depth for complex problems
  4. Extra high       Extra high reasoning depth for complex problems
  5. More reasoning…  Max and Ultra consume usage limits faster
  d default · s session · esc back`)!;
assert.equal(effort.sessionOnly, true);
assert.deepEqual(menuKeys(effort, menuEntry(effort, "high")), ["\x1b[B", "s"]);
assert.deepEqual(menuKeys(effort, menuEntry(effort, "low")), ["\x1b[A", "s"]);
assert.deepEqual(menuKeys(effort, 1), ["s"]);
assert.deepEqual(menuKeys(effort, 4), ["5"], "a further list is opened, not applied");

const access = toolMenu(`  Update Model Permissions
› 1. Ask for approval (current)  Read and edit workspace files and run commands, with approval required for
                                 internet access or edits outside the workspace
  2. Approve for me              Only ask for actions detected as potentially unsafe
  3. Full Access                 Use with caution: Codex can edit files outside this workspace and access the
                                 internet without approval
  4. Read Only                   Read workspace files, with approval required for edits or internet access
  enter select · esc back`)!;
assert.deepEqual(
  access.entries.map((e) => profileLevel(e.title)),
  ["auto", "auto", "full", "ask"],
);
assert.equal(access.sessionOnly, false, "permissions hold for the session anyway");

assert.equal(toolMenu("I did:\n1. Fixed it\n2. Tested it\n\n› Ask Codex to do anything"), null);
assert.equal(toolMenu("  Update Model Permissions\n›    Loading permission profiles…"), null);

// Codex has no /effort, and /approvals is gone (PRD 6.5.8).
assert.equal(commandOfKind("codex", "effort"), null);
assert.equal(commandOfKind("codex", "access")?.text, "/permissions");
assert.equal(commandOfKind("claude", "access"), null, "Claude Code changes its mode by a key");

const pane = (permission?: "ask" | "auto" | "full", sessionId = "a") => ({
  tab: "loki",
  agentCli: "codex",
  sessionId,
  ...(permission ? { permission } : {}),
});
assert.deepEqual(levelChanges([pane("auto")], [pane("full")]), [
  { tab: "loki", from: "auto", to: "full" },
]);
assert.deepEqual(levelChanges([pane()], [pane("full")]), [], "not known before");
assert.deepEqual(levelChanges([pane("auto", "b")], [pane("full")]), [], "another session");
console.log("tool-menu: ok");
