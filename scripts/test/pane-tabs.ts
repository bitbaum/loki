/**
 * Every open session is named by its AI tool; none is "Loki · Ready" (R103).
 *
 * Run: npx tsx scripts/test/pane-tabs.ts
 */
import assert from "node:assert/strict";
import { orderTabTools, tabByFolder, toolSeenIn, unseenSessions } from "@/lib/pane-tabs";

const folders: Record<string, string> = {
  loki: "/home/u/.loki/worktrees/loki-1/0a1b",
  "loki~2": "/home/u/.loki/worktrees/loki-2/0c1d",
  "loki~3": "/home/u/.loki/worktrees/loki-2/0c1d",
};
const tabs = ["loki", "loki~2", "loki~3", "Install Codex"];
const folderOf = (t: string) => folders[t] ?? null;
const byFolder = tabByFolder(tabs, folderOf);
// The project's own tab in a worktree: the folder's name says nothing of it.
assert.equal(byFolder.get("/home/u/.loki/worktrees/loki-1/0a1b"), "loki");
assert.equal(byFolder.get("/home/u/.loki/worktrees/loki-2/0c1d"), "loki~2");

assert.deepEqual(
  unseenSessions({
    openTabs: tabs,
    seen: (t) => t === "loki",
    folderOf,
    toolOf: (t) => (t.startsWith("loki") ? "codex" : null),
  }).map((s) => [s.tab, s.agentCli]),
  [
    ["loki~2", "codex"],
    ["loki~3", "codex"],
  ],
  "an installer has no AI tool and gets no made-up one",
);

// The tool Loki started is the session, whatever else runs in its folder (R102).
const dir = "/home/u/dev/shop";
const claude = { agentId: "claude", cwd: dir, pid: 41 };
const codex = { agentId: "codex", cwd: dir, pid: 42 };
const deeper = { agentId: "codex", cwd: `${dir}/web`, pid: 43 };
const ids = (list: { agentId: string; pid: number }[]) => list.map((p) => `${p.agentId}:${p.pid}`);
assert.deepEqual(ids(orderTabTools([claude, deeper, codex], { agentId: "codex", cwd: dir })), [
  "codex:42",
  "claude:41",
  "codex:43",
]);
assert.deepEqual(
  ids(orderTabTools([claude], { agentId: "codex", cwd: dir })),
  ["codex:0", "claude:41"],
  "a tool whose process cannot be seen still names its own session",
);
assert.deepEqual(
  ids(orderTabTools([codex, claude], null)),
  ids(orderTabTools([claude, codex], null)),
  "the order does not change between two reports",
);
assert.equal(toolSeenIn([claude], { agentId: "codex", cwd: dir }), false);
assert.equal(toolSeenIn([deeper], { agentId: "codex", cwd: dir }), true);
console.log("pane-tabs: ok");
