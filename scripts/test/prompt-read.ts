/**
 * Every prompt a session got is read from the AI tool's own log, with who
 * sent it, how, and the PRD items it names (R138.1, R138.2).
 *
 * Run: npx tsx scripts/test/prompt-read.ts
 */
import assert from "node:assert/strict";
import { coversItem, itemIdsIn, parseItemList } from "@/lib/prompts/item-ids";
import { projectOfFolder } from "@/lib/prompts/project-of-folder";
import { newPromptScan, promptLogOn, scanPromptLine } from "@/lib/prompts/read";

// ── The items a text names ────────────────────────────────────────────────
assert.deepEqual(itemIdsIn("Order: R74, R61 and R137.3; then R0.1a."), [
  "R74",
  "R61",
  "R137.3",
  "R0.1a",
]);
assert.deepEqual(itemIdsIn("incl. R1–R4, billing S0-S2 needs G"), [
  "R1",
  "R2",
  "R3",
  "R4",
  "S0",
  "S1",
  "S2",
]);
assert.deepEqual(itemIdsIn("put it in a Cloudflare R2 bucket or AWS S3"), []);
assert.deepEqual(itemIdsIn("PR2 /R74/x r74 R74.md fooR74 #R9"), []);
assert.deepEqual(parseItemList("R74, R137.3"), ["R74", "R137.3"]);
assert.equal(parseItemList("R74 and more"), null);
assert.equal(coversItem("R137.3", "R137"), true);
assert.equal(coversItem("R13", "R1"), false);

// ── Claude Code ───────────────────────────────────────────────────────────
const base = {
  sessionId: "ec19c814-6eab-444e-b3c0-0953897808f3",
  cwd: "/home/ubuntu/.loki/worktrees/loki-447ddf4d/447ddf4d",
  gitBranch: "prd-remainder-447",
  isSidechain: false,
};
const claude = newPromptScan("claude");
const read = (line: object) => scanPromptLine(claude, JSON.stringify({ ...base, ...line }));
const token = `ghp_${"a1B2c3D4e5F6g7H8i9J0"}k1L2m3N4o5P6`;

const typed = read({
  type: "user",
  uuid: "u1",
  promptId: "fde7043c-927e-4956-a38b-4f42f637a3da",
  promptSource: "typed",
  origin: { kind: "human" },
  timestamp: "2026-12-22T20:10:00.000Z",
  message: { role: "user", content: `Finish R74 with the token ${token}` },
})!;
assert.equal(typed.ref, "fde7043c", "the id the prompt hook tells the session");
assert.deepEqual(typed.items, ["R74"]);
assert.equal(typed.sender, "person");
assert.equal(typed.how, "typed");
assert.equal(typed.branch, "prd-remainder-447");
assert.ok(!typed.text.includes(token), "a secret never leaves the machine");
assert.match(typed.text, /^Finish R74 with the token /);

// What it cost and which model answered, counted once per answer.
for (const n of [1, 2])
  read({
    type: "assistant",
    uuid: `a${n}`,
    timestamp: "2026-12-22T20:11:00.000Z",
    message: { id: "msg_1", model: "claude-opus-5-6", usage: { output_tokens: 500 }, content: [] },
  });
assert.deepEqual(claude.current, {
  key: typed.key,
  model: "claude-opus-5-6",
  outputTokens: 500,
  lastAt: "2026-12-22T20:11:00.000Z",
});

const queued = read({
  type: "attachment",
  uuid: "q1",
  timestamp: "2026-12-23T01:27:00.000Z",
  attachment: {
    type: "queued_command",
    prompt: "Queue this: R138 after R137",
    source_uuid: "6e09a3c7-6ede-4a6b-9f3d-c1a0e9891f62",
    origin: { kind: "human" },
  },
})!;
assert.equal(queued.how, "queued");
assert.deepEqual(queued.items, ["R138", "R137"]);
assert.equal(claude.current?.outputTokens, 0, "the next prompt counts for itself");

const peer = read({
  type: "user",
  uuid: "p1",
  isMeta: true,
  origin: { kind: "peer" },
  timestamp: "2026-12-23T01:28:00.000Z",
  message: { role: "user", content: "Another Claude session sent a message: look at R9" },
})!;
assert.equal(peer.sender, "agent");
assert.equal(peer.how, "sent");
const pasted = read({
  type: "user",
  uuid: "p2",
  timestamp: "2026-12-23T01:28:30.000Z",
  message: { role: "user", content: '<pasted_content id="a026">\nFix R70\n</pasted_content>' },
})!;
assert.equal(pasted.text, "Fix R70", "the same words Loki has when it sent them");
const loki = read({
  type: "user",
  uuid: "l1",
  origin: { kind: "human" },
  timestamp: "2026-12-23T01:29:00.000Z",
  message: { role: "user", content: "Message from Loki, not from the person: free some memory" },
})!;
assert.equal(loki.sender, "loki");

// Not prompts: results, notes, summaries, a subagent's own conversation.
const said = { timestamp: "2026-12-23T01:30:00.000Z", uuid: "x" };
for (const line of [
  { type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } },
  { type: "user", isMeta: true, message: { content: "Caveat: The messages below…" } },
  { type: "user", isCompactSummary: true, message: { content: "This session is being continued" } },
  { type: "user", isSidechain: true, message: { content: "Look for files" } },
  { type: "user", message: { content: "<command-name>/clear</command-name>" } },
  {
    type: "attachment",
    attachment: {
      type: "queued_command",
      prompt: "<task-notification>done",
      origin: { kind: "task-notification" },
    },
  },
])
  assert.equal(read({ ...said, ...line }), null, JSON.stringify(line));
assert.equal(scanPromptLine(claude, '{"type":"user", cut off'), null);

assert.equal(promptLogOn({}), true);
assert.equal(promptLogOn({ LOKI_PROMPT_LOG: "off" }), false);

// ── Codex ─────────────────────────────────────────────────────────────────
const codex = newPromptScan("codex");
const c = (type: string, payload: object) =>
  scanPromptLine(codex, JSON.stringify({ timestamp: "2026-12-22T20:37:24.000Z", type, payload }));
c("session_meta", {
  session_id: "01a29f79",
  cwd: "/home/ubuntu/dev/loki",
  git: { branch: "main" },
});
c("turn_context", { type: "x", cwd: "/home/ubuntu/dev/loki", model: "gpt-6.2-sol" });
const message = (id: string, text: string) =>
  c("response_item", {
    type: "message",
    id,
    role: "user",
    content: [{ type: "input_text", text }],
  });
assert.equal(message("msg_0", "# AGENTS.md instructions\n\nrules"), null);
const asked = message("msg_abcdef12", "Fix R70")!;
assert.equal(asked.tool, "codex");
assert.equal(asked.folder, "/home/ubuntu/dev/loki");
c("event_msg", { type: "token_count", info: { last_token_usage: { output_tokens: 6 } } });
assert.deepEqual(codex.current, {
  key: asked.key,
  model: "gpt-6.2-sol",
  outputTokens: 6,
  lastAt: "2026-12-22T20:37:24.000Z",
});

// ── Whose project a folder is ─────────────────────────────────────────────
const projects = [
  { id: "1", name: "Loki", slug: "loki", dirPath: "/home/ubuntu/dev/loki" },
  { id: "2", name: "Center SOM", slug: "center-som", dirPath: "/home/ubuntu/dev/center-som" },
];
assert.equal(projectOfFolder(projects, base.cwd)?.id, "1");
assert.equal(projectOfFolder(projects, "/home/ubuntu/dev/loki/desktop")?.id, "1");
assert.equal(projectOfFolder(projects, "/home/ubuntu/dev/loki-old"), null);
assert.equal(projectOfFolder(projects, "/x/worktrees/center-som-0a1b2c3d/0a1b2c3d")?.id, "2");
assert.equal(projectOfFolder(projects, "/home/ubuntu/diary"), null, "nobody's project: not kept");
console.log("prompt-read: ok");
