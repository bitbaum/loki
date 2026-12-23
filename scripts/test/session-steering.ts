/**
 * Per-CLI session steering on recorded fixtures (brief A6): list parse, resume
 * command, transcript path, wait detection, the durable transcript with its
 * secrets filter, and the spawn-time model and label. No vendor is called.
 * Run: npx tsx scripts/test/session-steering.ts
 */
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { CLAUDE_BG_ID_SED, claudeAdapter } from "@/lib/agents/claude";
import { codexAdapter } from "@/lib/agents/codex";
import { geminiAdapter } from "@/lib/agents/gemini";
import {
  claudeModelArg,
  parseClaudeModelAliases,
  sessionNameArg,
  strongestClaudeModel,
} from "@/lib/agents/claude-models";
import { detectSessionWaiting, steeringFor } from "@/lib/agents/session-steering";
import {
  clampTranscriptLast,
  codexRolloutCwd,
  filterSecrets,
  parseTranscriptRead,
  transcriptItemsFor,
} from "@/lib/session-transcript";
import { validateCommand } from "../../desktop/src/main/command-validator";

const fx = (name: string) =>
  readFileSync(join(__dirname, "fixtures", "session-steering", name), "utf8");

// ── the model and the label are given at spawn, never typed ─────────────────
const help = `  --mcp-config <configs...>             Load MCP servers
  --model <model>                       Model for the current session. Use an
                                        alias for the latest model (e.g.
                                        'fable', 'opus', or 'sonnet') or a
                                        model's full name.
  -n, --name <name>                     Set a display name for this session`;
assert.deepEqual(parseClaudeModelAliases(help), ["fable", "opus", "sonnet"]);
assert.equal(strongestClaudeModel(parseClaudeModelAliases(help)), "fable");
assert.equal(strongestClaudeModel(["sonnet", "opus"]), "opus", "rank, not list order");
assert.equal(strongestClaudeModel([]), "opus", "no help read: never the weakest");
assert.deepEqual(parseClaudeModelAliases("no such option"), []);
assert.equal(claudeModelArg("Opus"), "opus");
assert.equal(claudeModelArg("claude-opus-5-5"), "claude-opus-5-5");
assert.equal(claudeModelArg("gpt-5.4"), null, "another provider's model is dropped");
assert.equal(claudeModelArg("opus; rm -rf /"), null);
assert.equal(sessionNameArg("  DHE-21\n drills "), "DHE-21 drills");

/** Without the status line that keeps the limits: whether a machine gets it
 *  depends on its own settings (scripts/test/tool-limits.ts). */
const claudeLaunch = (opts: Parameters<typeof claudeAdapter.buildLaunchCommand>[0]) =>
  claudeAdapter.buildLaunchCommand(opts).replace(/ --settings '(?:[^']|'\\'')*'/g, "");
const launch = claudeLaunch({
  dir: "/home/ubuntu/dev/heidi",
  model: "opus",
  name: "DHE-21 drills",
});
// A named session is one of Claude Code's own background sessions, and the
// terminal attaches to it: only those are in its session view (Left arrow).
assert.ok(
  launch.endsWith(
    `cd '/home/ubuntu/dev/heidi' && { LOKI_BG=$(claude --bg --model 'opus' --name 'DHE-21 drills' </dev/null 2>/dev/null | sed -n 's/.*claude attach \\([0-9a-f]\\{8\\}\\).*/\\1/p' | head -n 1); ` +
      `if [ -n "$LOKI_BG" ]; then loki_bg_end() { [ -n "$LOKI_BG" ] && claude stop "$LOKI_BG" >/dev/null 2>&1; LOKI_BG=; }; ` +
      `trap loki_bg_end EXIT; trap 'loki_bg_end; exit 129' HUP TERM; claude attach "$LOKI_BG"; ` +
      `else claude --model 'opus' --name 'DHE-21 drills'; fi; }`,
  ),
  launch,
);
// The id is read out of what \`claude --bg\` prints.
{
  const printed =
    "backgrounded · 88437455 · DHE-21 drills (idle — send a prompt to start)\n  claude agents             list sessions\n  claude attach 88437455    open in this terminal\n  claude logs 88437455      show recent output\n";
  const read = (text: string) =>
    execFileSync("sh", ["-c", `${CLAUDE_BG_ID_SED} | head -n 1`], {
      input: text,
      encoding: "utf8",
    }).trim();
  assert.equal(read(printed), "88437455");
  assert.equal(
    read("error: unknown option '--bg'\n"),
    "",
    "an older Claude Code: the plain launch runs",
  );
}
// Resumed under its name, it is a background session again.
assert.match(
  claudeLaunch({ dir: "/d", sessionId: "abc", name: "DHE-21 drills" }),
  /claude --bg --resume 'abc' --name 'DHE-21 drills' <\/dev\/null/,
);
assert.doesNotMatch(launch, /\/model/);
assert.match(
  claudeLaunch({ dir: "/d", sessionId: "abc", model: "gpt-5.4" }),
  /claude --resume 'abc'$/,
  "a model the CLI does not have is not passed",
);
assert.match(
  claudeLaunch({ dir: "/d" }),
  /&& claude$/,
  "an omitted permission leaves Claude on the machine's own setting",
);
assert.match(
  claudeLaunch({ dir: "/d", effort: "high" }),
  /claude --effort 'high'$/,
  "a chosen effort is given to Claude at spawn",
);
assert.match(
  claudeLaunch({ dir: "/d", name: "DHE-21 drills", effort: "max" }),
  /claude --bg --name 'DHE-21 drills' --effort 'max'/,
  "a named Claude session carries the same effort on --bg",
);
assert.doesNotMatch(
  claudeLaunch({ dir: "/d", effort: "auto" }),
  /--effort/,
  "Auto leaves Claude on its own default",
);
assert.match(
  claudeLaunch({ dir: "/d", permission: "full" }),
  /--permission-mode bypassPermissions/,
  "Full access is given to Claude at spawn",
);
assert.match(claudeLaunch({ dir: "/d", permission: "ask" }), /--permission-mode manual/);

// ── list, resume, transcript path ───────────────────────────────────────────
const claude = steeringFor("claude")!;
const codex = steeringFor("codex")!;
const gemini = steeringFor("gemini")!;
assert.equal(steeringFor("grok"), null);
assert.equal(claudeAdapter.steering, claude);
assert.equal(codexAdapter.steering, codex);
const codexDefault = codexAdapter.buildLaunchCommand({ dir: "/d", resumeLatest: true });
for (const model of ["sonnet", "haiku", "opus", "another-provider/model"]) {
  assert.equal(
    codexAdapter.buildLaunchCommand({ dir: "/d", model, resumeLatest: true }),
    codexDefault,
  );
}
assert.doesNotMatch(codexDefault, /--model/);
assert.equal(geminiAdapter.steering, gemini);

assert.equal(claude.listSessionsCommand(), "claude agents --json");
assert.equal(claude.listSessionsCommand({ all: true }), "claude agents --json --all");
const listed = claude.parseSessions(fx("claude-agents.json"));
assert.equal(listed.length, 2);
assert.equal(listed[0]!.sessionId, "b1d5bd70-2100-4721-9d36-82d37364e19d");
assert.equal(listed[0]!.title, "DHE-21 drills");
assert.match(listed[0]!.cwd!, /worktrees\/heidi-b1d5bd70/);
assert.deepEqual(claude.parseSessions("not json"), []);
assert.equal(claude.resumeCommand("b1d5"), "claude --resume 'b1d5'");
assert.match(
  claude.transcriptPath({ cwd: "/home/ubuntu/dev/heidi", sessionId: "s1" }),
  /^\.claude\/projects\/-home-ubuntu-dev-heidi\/s1\.jsonl$/,
);

assert.equal(codex.listSessionsCommand({ all: true }), "codex resume --all");
const codexListed = codex.parseSessions(fx("codex-resume.txt"));
assert.equal(codexListed[0]!.sessionId, "0199aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee");
assert.equal(codexListed[0]!.cwd, "/home/ubuntu/dev/heidi");
assert.equal(codex.resumeCommand("0199"), "codex resume '0199'");
assert.match(codex.transcriptPath({ cwd: "/x", sessionId: "0199" }), /rollout-\*-0199\.jsonl$/);

assert.equal(gemini.listSessionsCommand(), "gemini --list-sessions");
const geminiListed = gemini.parseSessions(fx("gemini-sessions.txt"));
assert.equal(geminiListed[0]!.sessionId, "0f3c2a10-1111-4222-8333-444455556666");
assert.equal(geminiListed[0]!.title, "tidy the footer");
assert.equal(gemini.resumeCommand("0f3c"), "gemini --resume '0f3c'");
assert.match(
  gemini.transcriptPath({ cwd: "/x", projectHash: "abc" }),
  /^\.gemini\/tmp\/abc\/chats$/,
);
// A restart resumes Gemini by id (it used to come back fresh).
const geminiBinDir = mkdtempSync(join(tmpdir(), "loki-gemini-"));
writeFileSync(join(geminiBinDir, "gemini"), '#!/bin/sh\necho "--skip-trust --approval-mode"\n', {
  mode: 0o755,
});
const originalPath = process.env.PATH;
process.env.PATH = geminiBinDir;
assert.match(
  geminiAdapter.buildLaunchCommand({ dir: "/d", sessionId: "0f3c2a10-1111" }),
  /--resume '0f3c2a10-1111' \|\| gemini /,
);
assert.doesNotMatch(geminiAdapter.buildLaunchCommand({ dir: "/d" }), /--resume/);
process.env.PATH = originalPath;
rmSync(geminiBinDir, { recursive: true, force: true });

// ── waiting, on recorded screens ────────────────────────────────────────────
assert.equal(detectSessionWaiting("claude", fx("claude-permission.txt")), "permission");
assert.equal(detectSessionWaiting("claude", fx("claude-model-picker.txt")), "dialog");
assert.equal(detectSessionWaiting("claude", fx("claude-working.txt")), null);
assert.equal(
  detectSessionWaiting("claude", "OAuth token has expired. Please run /login"),
  "sign_in",
);
assert.equal(detectSessionWaiting("codex", fx("codex-approval.txt")), "permission");
assert.equal(detectSessionWaiting("gemini", fx("gemini-approval.txt")), "permission");
assert.equal(detectSessionWaiting("grok", fx("claude-permission.txt")), null);
assert.equal(detectSessionWaiting("claude", null), null);
// Only what the screen wants NOW: a prompt that scrolled away is not waiting.
assert.equal(
  detectSessionWaiting("claude", `${fx("claude-permission.txt")}\n${"output\n".repeat(40)}`),
  null,
);

// ── the durable transcript ──────────────────────────────────────────────────
const claudeItems = transcriptItemsFor("claude", fx("claude-log.jsonl"), 20);
assert.deepEqual(
  claudeItems.map((i) => i.role),
  ["user", "assistant", "tool", "assistant"],
);
assert.equal(claudeItems[0]!.text, "what did you change in PR 464?");
assert.equal(claudeItems[2]!.tool, "Bash");
const whole = JSON.stringify(claudeItems);
assert.doesNotMatch(whole, /ghp_abcdefghij|sk-ant-api03/, "the secrets fixture never leaves");
assert.match(whole, /\[hidden\]/);
assert.equal(transcriptItemsFor("claude", fx("claude-log.jsonl"), 2).length, 2, "last N");

const codexItems = transcriptItemsFor("codex", fx("codex-rollout.jsonl"), 20);
assert.deepEqual(
  codexItems.map((i) => i.role),
  ["user", "tool", "assistant"],
  "the harness's environment note is not the person's message",
);
assert.equal(codexItems[0]!.text, "add the drills page");
assert.equal(codexRolloutCwd(fx("codex-rollout.jsonl").split("\n")[0]!), "/home/ubuntu/dev/heidi");

const geminiItems = transcriptItemsFor("gemini", fx("gemini-chat.json"), 20);
assert.deepEqual(
  geminiItems.map((i) => i.role),
  ["user", "assistant", "tool"],
);

assert.equal(filterSecrets("DATABASE_PASSWORD=hunter2hunter2 ok"), "DATABASE_PASSWORD=[hidden] ok");
assert.equal(filterSecrets("postgres://loki:s3cr3tpw@db/loki"), "[hidden]db/loki");
assert.equal(filterSecrets("nothing here"), "nothing here");
assert.equal(clampTranscriptLast("20"), 20);
assert.equal(clampTranscriptLast(100000), 200);
assert.equal(clampTranscriptLast("x"), 20);
assert.equal(parseTranscriptRead('No running agent for "x" on this runner.'), null);
assert.equal(
  parseTranscriptRead(JSON.stringify({ kind: "transcript", provider: "claude", items: [] }))
    ?.provider,
  "claude",
);

// ── the runner keeps the new fields (an unlisted one is dropped) ────────────
const dispatch = validateCommand({
  id: "c1",
  type: "dispatch",
  payload: {
    tab: "Heidi~b1d5bd70",
    dir: "/home/ubuntu/dev/heidi",
    agent: "claude",
    prompt: "what did you change in PR 464?",
    model: "opus",
    name: "DHE-21 drills",
    resume: true,
  },
});
assert.ok(dispatch.ok && dispatch.command.type === "dispatch");
if (dispatch.ok && dispatch.command.type === "dispatch") {
  assert.equal(dispatch.command.payload.name, "DHE-21 drills");
  assert.equal(dispatch.command.payload.model, "opus");
  assert.equal(dispatch.command.payload.resume, true);
}
const read = validateCommand({
  id: "c2",
  type: "peek_tab",
  payload: { tab: "Heidi~b1d5bd70", transcript: { last: 500, provider: "claude" } },
});
assert.ok(read.ok && read.command.type === "peek_tab");
if (read.ok && read.command.type === "peek_tab") {
  assert.deepEqual(read.command.payload.transcript, { last: 200, provider: "claude" });
}

console.log("✓ session-steering: spawn model/label, list, resume, transcript, waiting, per CLI");
