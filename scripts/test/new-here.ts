/**
 * Something new on a person's own computer: which computers can take it, where
 * it goes, and that Loki Desktop makes only that one kind of folder.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeOwnFolder, ownFolderHere } from "../../desktop/src/main/own-folder";
import type { MachineRow } from "../../src/db/schema/machines";
import { ownFolderFor, ownFolderName } from "../../src/lib/agent-execution/own-folder";
import { projectChannelLock } from "../../src/lib/execution-access";
import { newHereComputers } from "../../src/lib/new-here";
import { suggestedName } from "../../src/lib/new-here-words";

// A hook run from a worktree exports these; git below must not reach that one.
for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"])
  delete process.env[k];

// The place: a plain name, nothing that climbs out of the folder.
assert.equal(ownFolderFor("Sort my invoices!"), "~/Loki/sort-my-invoices");
assert.equal(ownFolderFor("???"), null);
assert.equal(ownFolderName("~/Loki/invoices"), "invoices");
for (const dir of ["~/Loki/../.ssh", "~/Loki/a/b", "~/Loki/", "~/dev/x", "/home/x/Loki/a"])
  assert.equal(ownFolderName(dir), null, dir);
// It exists on that computer only, so no other machine may be given its work.
assert.equal(projectChannelLock({ dirPath: "~/Loki/invoices" }), "local");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "loki-new-here-"));
try {
  const at = path.join(home, "Loki", "invoices");
  assert.equal(ownFolderHere("~/Loki/invoices", home), at);
  assert.equal(fs.existsSync(at), false, "reading makes nothing");
  assert.equal(makeOwnFolder("~/Loki/invoices", home), at);
  const log = execFileSync("git", ["-C", at, "log", "--format=%an %s"], { encoding: "utf8" });
  assert.equal(log.trim(), "Loki Start");
  fs.writeFileSync(path.join(at, "work.txt"), "kept");
  makeOwnFolder("~/Loki/invoices", home);
  assert.equal(fs.readFileSync(path.join(at, "work.txt"), "utf8"), "kept");
  assert.equal(makeOwnFolder("/somewhere/else", home), "/somewhere/else");
  assert.deepEqual(fs.readdirSync(home), ["Loki"]);
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}

const now = Date.now();
const tool = (id: string, over = {}) => ({
  id,
  installed: true,
  auth: "login",
  probe: null,
  ...over,
});
const row = (machineId: string, over: object) =>
  ({
    machineId,
    channel: "local",
    name: machineId,
    runnerVersion: "0.8.101",
    firstSeenAt: new Date(now - 60_000),
    lastSeenAt: new Date(now),
    aiTools: [tool("codex")],
    info: null,
    ...over,
  }) as unknown as MachineRow;
const list = newHereComputers(
  [
    row("old-app", { runnerVersion: "0.8.100" }),
    row("signed-out", { aiTools: [tool("claude", { auth: "none" })] }),
    row("turned-off", { aiTools: [tool("grok")] }),
    row("ready", {}),
    row("asleep", { lastSeenAt: new Date(now - 3 * 3_600_000) }),
    row("cloud", { channel: "cloud" }),
  ],
  ["claude", "codex"],
  now,
);
const of = (id: string) => list.find((c) => c.id === id);
assert.deepEqual(of("ready"), {
  id: "ready",
  name: "ready",
  online: true,
  current: true,
  tool: "codex",
});
assert.equal(list[0]?.id, "ready", "the one that can begin comes first");
assert.equal(of("old-app")?.current, false);
assert.equal(of("signed-out")?.tool, null);
assert.equal(of("turned-off")?.tool, null);
assert.equal(of("asleep")?.online, false);
assert.equal(of("cloud"), undefined);

assert.equal(suggestedName("A tool that sorts my invoices by month"), "tool sorts invoices");
assert.equal(suggestedName(""), "");
console.log("new-here: ok");
