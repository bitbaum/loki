/**
 * The morning of 23 Dec 2026 (R137.7, R137.9): Claude Code's new version could
 * not start, new sessions were refused as "not installed", and the heartbeat
 * lost everything about the machine, a crashed session included.
 *
 * Run: npx tsx scripts/test/claude-start.ts
 */
import { testStateDir } from "./lib/state-dir";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { agentCannotStartMessage } from "@/lib/agents/launch-check";
import {
  claudeLink,
  claudeVersionFile,
  linkedClaudeVersion,
  newestFirst,
} from "@/lib/agents/claude-versions";
import { cannotStart } from "@/lib/agents/start-failure";
import { lokiUpdatesTools, sanitizeToolUpdate, toolVersionLine } from "@/lib/agents/tool-updates";
import { sanitizeMachineInfo } from "@/lib/machine-info";
import { quietExec } from "@/lib/quiet-exec";
import { sanitizeSessionEnds, sessionEndReason } from "@/lib/session-end";

const sealed = { LOKI_EXECUTOR: "sandbox", LOKI_SANDBOX_RUNTIME: "podman" };

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "loki-claude-start-"));

  // A start failure in words; a slow or unhappy program is not one.
  assert.match(cannotStart({ code: "ETXTBSY" })!, /file is busy/);
  assert.match(cannotStart({ code: "ELOOP" })!, /refused to start it \(ELOOP\)/);
  for (const e of [
    null,
    { code: 1 },
    { code: "ETIMEDOUT" },
    { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" },
  ])
    assert.equal(cannotStart(e), null);
  assert.equal(
    agentCannotStartMessage("Claude Code 2.1.357 can't start: its file is busy", "cloud"),
    "Claude Code 2.1.357 can't start: its file is busy. Nothing was started on the cloud runner. Try again in a minute, or use another AI tool.",
  );

  // The kind of failure Node throws instead of handing to the callback, as it
  // does for a busy file: here a link that points at itself.
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  fs.symlinkSync("claude", path.join(bin, "claude"));
  assert.throws(() => execFile(path.join(bin, "claude"), [], () => undefined), /ELOOP/);
  const answer = await quietExec(path.join(bin, "claude"), ["--version"]);
  assert.equal(answer.ok, false);
  assert.match(answer.cannotStart!, /ELOOP/);

  // The heartbeat of a machine whose Claude cannot start still says who ended.
  const crash = {
    tab: "loki~447ddf4d",
    why: "crash",
    at: new Date(Date.now() - 60_000).toISOString(),
  };
  fs.writeFileSync(path.join(testStateDir, "session-ends.json"), JSON.stringify([crash]));
  const PATH = process.env.PATH;
  process.env.PATH = `${bin}:${PATH}`;
  const { readMachineInfo } = await import("../../desktop/src/main/machine-info");
  const sent = sanitizeMachineInfo(JSON.parse(JSON.stringify(await readMachineInfo())));
  process.env.PATH = PATH;
  assert.ok(sent, "the machine is still described");
  assert.ok(
    sent.ended?.some((e) => e.tab === crash.tab),
    "the crashed session is in the heartbeat",
  );

  // Out of memory is said as such, and survives the way to the page.
  const [end] = sanitizeSessionEnds([
    { ...crash, at: "2026-12-23T07:04:57Z", exitCode: 137, outOfMemory: true },
  ]);
  assert.match(
    sessionEndReason(end!, Date.parse("2026-12-23T08:00:00Z")),
    /^Stopped: out of memory .*08:04/,
  );
  const { oomKillsIn, oomKilledJustNow } = await import("../../desktop/src/main/oom-watch");
  assert.equal(oomKillsIn("low 0\noom 3\noom_kill 2\noom_group_kill 1\n"), 2);
  assert.equal(oomKillsIn("low 0\n"), null);
  assert.equal(
    oomKilledJustNow(1_000, () => 2),
    false,
    "an old count is no news",
  );
  assert.equal(
    oomKilledJustNow(2_000, () => 3),
    true,
  );
  assert.equal(
    oomKilledJustNow(60_000, () => 3),
    false,
    "that was another one",
  );

  // The newest version that starts is used, and the newer one once it does.
  assert.deepEqual(newestFirst(["2.1.99", "2.1.356", "2.2.0"]), ["2.2.0", "2.1.356", "2.1.99"]);
  const home = path.join(root, "home");
  for (const v of ["2.1.354", "2.1.356", "2.1.357"]) {
    fs.mkdirSync(path.dirname(claudeVersionFile(home, v)), { recursive: true });
    fs.writeFileSync(claudeVersionFile(home, v), v);
  }
  fs.mkdirSync(path.dirname(claudeLink(home)), { recursive: true });
  fs.symlinkSync(claudeVersionFile(home, "2.1.357"), claudeLink(home));
  const { claudeSetAside, keepClaudeStarting } =
    await import("../../desktop/src/main/claude-start");
  const busy = (b: string) => (b.endsWith("2.1.357") ? "its file is busy" : null);
  assert.equal(keepClaudeStarting(home, busy, {}), false, "never on a person's own computer");
  assert.equal(linkedClaudeVersion(home), "2.1.357");
  assert.equal(keepClaudeStarting(home, busy, sealed), true);
  assert.equal(linkedClaudeVersion(home), "2.1.356");
  assert.equal(claudeSetAside()?.broken, "2.1.357");
  assert.equal(keepClaudeStarting(home, busy, sealed), false, "nothing more to change");
  const update = sanitizeToolUpdate({
    at: null,
    ok: true,
    setAside: { version: "2.1.357", why: "its file is busy" },
  });
  assert.equal(
    toolVersionLine({ version: "2.1.356 (Claude Code)", update }, () => ""),
    "Version 2.1.356. 2.1.357 can't start: its file is busy; Loki uses 2.1.356 until it does",
  );
  assert.equal(
    keepClaudeStarting(home, () => null, sealed),
    true,
  );
  assert.equal(linkedClaudeVersion(home), "2.1.357");
  assert.equal(claudeSetAside(), null);
  assert.equal(
    keepClaudeStarting(home, () => "damaged", sealed),
    false,
    "none starts: left alone",
  );
  assert.equal(linkedClaudeVersion(home), "2.1.357");
  assert.deepEqual(fs.readdirSync(path.dirname(claudeLink(home))), ["claude"]);

  // Loki updates the tools there, so theirs stay off inside a session.
  assert.equal(lokiUpdatesTools(sealed), true);
  assert.equal(lokiUpdatesTools({ ...sealed, LOKI_TOOL_UPDATES: "off" }), false);
  assert.equal(lokiUpdatesTools({}), false);

  fs.rmSync(root, { recursive: true, force: true });
  console.log("claude-start: ok");
}

void main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
