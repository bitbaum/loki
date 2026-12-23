/**
 * A builder refuses to launch an agent CLI it does not have, in words
 * (src/lib/agents/launch-check.ts). Before, a Codex project sent to the cloud
 * builder opened a terminal on "codex: command not found" and the run read as
 * an agent that never answered.
 *
 * Run: npx tsx scripts/test/agent-launch-check.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { agentNotInstalledMessage, missingAgentReason } from "@/lib/agents/launch-check";
import { findAdapter } from "@/lib/agents";
import { AGENT_SHELL_PREFLIGHT, shellCheckLine } from "@/lib/agent-execution/shell-preflight";

const cloud = agentNotInstalledMessage("Codex", "cloud");
assert.match(cloud, /^Codex is not installed on the cloud runner, so nothing was started\./);
assert.match(cloud, /Switch this project to an agent installed there/);
assert.match(cloud, /or install Codex on the cloud runner/);
assert.match(agentNotInstalledMessage("Grok", "local"), /not installed on this computer/);
assert.match(agentNotInstalledMessage("Grok", null), /not installed on this runner/);

const claudeAvailable = findAdapter("claude")!.detectAvailable().available;
assert.equal(
  missingAgentReason("claude", "cloud"),
  claudeAvailable ? null : agentNotInstalledMessage("Claude", "cloud"),
  "Claude is checked on the builder where it will run",
);
assert.equal(
  missingAgentReason("no-such-agent", "cloud"),
  null,
  "unknown ids are refused elsewhere",
);

const shell = (path: string) =>
  spawnSync("/bin/bash", ["-c", AGENT_SHELL_PREFLIGHT + "printf 'launched\\n'"], {
    encoding: "utf8",
    env: { ...process.env, PATH: path, SHELL: "/missing/loki/test-shell" },
  });
const success = shell(process.env.PATH ?? "");
assert.equal(success.status, 0, success.stderr);
assert.match(success.stdout, /Local shell check passed: shell, git, pnpm\. Tests .*\nlaunched/);
// What it found is kept with the session, not only printed (R42).
assert.match(shellCheckLine(success.stdout)!, /^Works: shell, git, pnpm\. Tests (?:can run|need)/);
assert.equal(shellCheckLine("› Ask Codex to do anything"), null);
const failure = shell("/missing/loki/test-path");
assert.equal(failure.status, 126);
assert.match(failure.stderr, /Check that Git is installed/);
assert.doesNotMatch(failure.stdout, /launched/);
assert.match(shellCheckLine(failure.stderr)!, /Check that Git is installed/);

console.log("✓ agent-launch-check: passed");
