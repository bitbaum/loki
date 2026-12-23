/**
 * Chat works for every AI tool Loki starts, and choosing Chat or Terminal
 * leaves the Browser open beside the session (R59). The log lines have the
 * shapes Cursor 2026.12.15 and Grok 1.0.100 wrote on 21 and 1 Dec 2026.
 */
import "./lib/state-dir";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { sessionLayout } from "@/components/terminal/session-layout";
import { TerminalViewSwitch } from "@/components/terminal/TerminalViewSwitch";
import { chatViewSupported, type TerminalViewMode } from "@/config/terminal-modes";
import { findAdapter } from "@/lib/agents";
import { LAUNCH_TOOLS } from "@/lib/agents/launch-registry";
import { transcriptItemsFor, transcriptLocation } from "@/lib/session-transcript";
import {
  newestFolderSessionId,
  readSessionTranscript,
} from "../../desktop/src/main/session-transcript-read";

for (const tool of LAUNCH_TOOLS) assert.ok(chatViewSupported(tool.id), `${tool.id} has a chat`);
assert.equal(chatViewSupported("shell"), false);

const lines = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
const cursor = lines([
  {
    role: "user",
    message: { content: [{ type: "text", text: "<available_subagent_types>\nlist" }] },
  },
  {
    role: "user",
    message: {
      content: [
        {
          type: "text",
          text: "<timestamp>Monday, Dec 21, 2026, 7:49 PM (UTC)</timestamp>\n<user_query>\nFix the header\n</user_query>",
        },
      ],
    },
  },
  {
    role: "assistant",
    message: {
      content: [
        { type: "text", text: "I'll start with git status." },
        {
          type: "tool_use",
          name: "Shell",
          input: { command: "git status", description: "Git status" },
        },
      ],
    },
  },
]);
assert.deepEqual(transcriptItemsFor("cursor", cursor, 20), [
  { role: "user", text: "Fix the header", at: "2026-12-21T19:49:00.000Z" },
  { role: "assistant", text: "I'll start with git status.", at: null },
  { role: "tool", text: "Git status", tool: "Shell", at: null },
]);

const grok = lines([
  { type: "system", content: "You are Grok" },
  { type: "user", content: [{ type: "text", text: "<user_info>\nOS Version: linux" }] },
  { type: "user", synthetic_reason: "skills", content: [{ type: "text", text: "skills" }] },
  {
    type: "user",
    prompt_index: 0,
    content: [{ type: "text", text: "<user_query>\nFix #419\n</user_query>" }],
  },
  { type: "reasoning", summary: [{ type: "summary_text", text: "thinking" }] },
  {
    type: "assistant",
    content: "Looking for it.",
    tool_calls: [{ id: "1", name: "grep", arguments: '{"path":"/x","pattern":"Back to"}' }],
  },
  { type: "tool_result", tool_call_id: "1", content: "found" },
]);
assert.deepEqual(transcriptItemsFor("grok", grok, 20), [
  { role: "user", text: "Fix #419", at: null },
  { role: "assistant", text: "Looking for it.", at: null },
  { role: "tool", text: "/x", tool: "grep", at: null },
]);

// Where each keeps it, and the newest session of the folder is the one read.
const home = mkdtempSync(join(tmpdir(), "loki-chat-"));
const cwd = mkdtempSync(join(tmpdir(), "loki.work-"));
async function read(provider: "cursor" | "grok", text: string) {
  const id = "01a230e9-2eca-7142-8699-5f31768f5359";
  const file = join(home, transcriptLocation(provider, { cwd, sessionId: id }));
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
  const got = await readSessionTranscript({
    tab: "t~12345678",
    last: 20,
    provider,
    dir: cwd,
    home,
  });
  assert.equal(got.sessionId, id);
  assert.equal(got.items[0]?.role, "user");
  assert.equal(got.items.length, 3);
  assert.equal(await newestFolderSessionId(provider, cwd, home), id);
}
assert.equal(
  transcriptLocation("cursor", { cwd: "/home/u/.loki/worktrees/a-1/1", sessionId: "s" }),
  ".cursor/projects/home-u-loki-worktrees-a-1-1/agent-transcripts/s/s.jsonl",
);
assert.equal(
  transcriptLocation("grok", { cwd: "/home/u/dev", sessionId: "s" }),
  ".grok/sessions/%2Fhome%2Fu%2Fdev/s/chat_history.jsonl",
);

// A restart brings the same conversation back, or a fresh one when it is gone.
for (const id of ["cursor", "grok"] as const) {
  const command = findAdapter(id)!.buildLaunchCommand({ dir: "/d", sessionId: "01a230e9-2eca" });
  assert.match(command, /&& \{ (\S+) .*--resume '01a230e9-2eca' \|\| \1 [^{}]*; \}$/);
  assert.doesNotMatch(findAdapter(id)!.buildLaunchCommand({ dir: "/d" }), /--resume/);
}

// Beside the session, Chat and Terminal change the session's side only; on a
// phone, where the Browser takes the session's place, they replace it.
const chosen: [TerminalViewMode, boolean | undefined][] = [];
const termView = {
  view: "browser",
  sessionView: "chat",
  chatAvailable: true,
  browserAvailable: true,
  setView: (v: TerminalViewMode, keep?: boolean) => chosen.push([v, keep]),
  closeBrowser: () => {},
} as unknown as Parameters<typeof sessionLayout>[0];
const wide = sessionLayout(termView, false, true, true);
assert.equal(wide.browserBeside, true);
assert.equal(wide.bodyView, "chat");
wide.setView("terminal");
const phone = sessionLayout(termView, false, true, false);
assert.equal(phone.bodyView, "browser");
phone.setView("terminal");
assert.deepEqual(chosen, [
  ["terminal", true],
  ["terminal", false],
]);
const pressed = (layout: typeof wide) =>
  [
    ...renderToStaticMarkup(
      createElement(TerminalViewSwitch, {
        view: layout.view,
        onViewChange: layout.setView,
        ...layout.switchViews,
      }),
    ).matchAll(/aria-pressed="true"[^>]*>.*?<\/svg>(\w+)/g),
  ].map((m) => m[1]);
assert.deepEqual(pressed(wide), ["Chat", "Browser"]);
assert.deepEqual(pressed(phone), ["Browser"]);

void (async () => {
  await read("cursor", cursor);
  await read("grok", grok);
  console.log("chat-for-every-tool: ok");
  process.exit(0);
})();
