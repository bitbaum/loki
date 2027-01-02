/**
 * Loki advises on the permission level and explains the screen (R61).
 *
 * Run: npx tsx scripts/test/terminal-tips.ts
 */
import assert from "node:assert/strict";
import { LAUNCH_PERMISSION_CHOICES, recommendLaunchPermission } from "@/lib/permission-level";
import {
  APPROVALS_BEFORE_ADVICE,
  TIP_MEMORY_START,
  approvalOn,
  countEdit,
  putAway,
  readTipMemory,
  terminalTip,
} from "@/lib/terminal-tips";

const usual = { tool: "claude", isOwner: false, firstSession: false, live: false };
assert.equal(recommendLaunchPermission(usual)?.level, "auto");
assert.equal(recommendLaunchPermission({ ...usual, firstSession: true })?.level, "ask");
assert.equal(recommendLaunchPermission({ ...usual, live: true })?.level, "ask");
// The owner starts on Balanced too; a live project is said, never changed for them.
const owner = recommendLaunchPermission({ ...usual, isOwner: true, live: true });
assert.equal(owner?.level, "auto");
assert.match(owner!.why, /live/);
assert.equal(recommendLaunchPermission({ ...usual, tool: "unknown" }), null);
for (const c of Object.values(LAUNCH_PERMISSION_CHOICES)) assert.ok(c.risk.length > 20);

const editAsk = [
  "Edit file src/app.ts",
  "Do you want to make this edit to app.ts?",
  "❯ 1. Yes",
  "  2. Yes, and don't ask again this session",
  "  3. No, and tell Claude what to do differently (esc)",
];
const runAsk = ["Bash command", "  rm -r out", "Do you want to proceed?", "❯ 1. Yes", "  2. No"];
assert.equal(approvalOn(editAsk), "edit");
assert.equal(approvalOn(runAsk), "command");
assert.equal(approvalOn(["● Done. The build passes.", "> "]), null);

const base = {
  agent: "claude",
  agentName: "Claude Code",
  permission: "ask" as const,
  edits: 0,
};
assert.match(terminalTip({ ...base, screen: editAsk })!.title, /changes a file/);
assert.match(terminalTip({ ...base, screen: runAsk })!.title, /runs a command/);
// Many routine edits answered: the level that asks less, with its risk and
// this tool's own way to change it. Never on a session that already has it.
const many = terminalTip({ ...base, screen: editAsk, edits: APPROVALS_BEFORE_ADVICE })!;
assert.match(many.title, /10 questions about routine edits/);
assert.match(many.body, /Shift\+Tab/);
assert.match(
  terminalTip({
    ...base,
    agent: "codex",
    agentName: "Codex",
    screen: editAsk,
    edits: APPROVALS_BEFORE_ADVICE,
  })!.body,
  /\/permissions/,
);
assert.doesNotMatch(
  terminalTip({ ...base, permission: "auto" as never, screen: editAsk, edits: 50 })!.title,
  /routine/,
);

assert.match(
  terminalTip({ ...base, screen: ["Unknown command: /modle"] })!.title,
  /does not know \/modle/,
);
assert.match(terminalTip({ ...base, screen: ["bash: jq: command not found"] })!.title, /“jq”/);
assert.equal(terminalTip({ ...base, screen: ["● Reading 4 files"] }), null);
assert.equal(terminalTip({ ...base, agent: null, screen: editAsk }), null, "a shell gets no guess");

// Kept on the device: a tip put away stays away, the level advice counts anew.
let memory = countEdit(TIP_MEMORY_START, "claude");
memory = putAway(memory, terminalTip({ ...base, screen: runAsk })!, "claude");
assert.deepEqual(memory, { off: false, seen: ["approval:command"], edits: { claude: 1 } });
assert.deepEqual(putAway(memory, many, "claude").edits, { claude: 0 });
assert.deepEqual(readTipMemory(JSON.stringify(memory)), memory);
assert.deepEqual(readTipMemory("null"), TIP_MEMORY_START);
console.log("terminal-tips: ok");
