/**
 * The AI tools on a machine: which version, which models, and an update that
 * never changes a tool under a session (R137.5).
 *
 * Run: npx tsx scripts/test/tool-updates.ts
 */
import "./lib/state-dir";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { keepingVersions } from "../../desktop/src/main/tool-updates";
import {
  planToolUpdate,
  sanitizeToolUpdate,
  toolModelsLine,
  toolUpdatesOn,
  toolVersionLine,
} from "@/lib/agents/tool-updates";

const now = Date.parse("2026-12-23T04:00:00Z");
const hours = (n: number) => new Date(now - n * 3_600_000).toISOString();
const plan = (
  id: string,
  states: string[],
  last: { at: string | null; ok: boolean } | null = null,
  installed = true,
) => planToolUpdate({ id, installed, sessions: states.map((state) => ({ state })), last, now });

assert.deepEqual(plan("claude", []), { kind: "run" });
assert.deepEqual(
  plan("claude", ["idle", "ended"]),
  { kind: "run" },
  "its versions sit side by side",
);
assert.deepEqual(plan("claude", ["working", "idle"]), { kind: "wait", why: "1 session working" });
assert.deepEqual(plan("claude", ["unknown"]), { kind: "wait", why: "1 session working" });
assert.deepEqual(plan("codex", ["idle", "waiting"]), { kind: "wait", why: "2 sessions open" });
assert.deepEqual(plan("codex", ["ended"]), { kind: "run" });
assert.deepEqual(plan("gemini", []), { kind: "leave" }, "no update command of its own");
assert.deepEqual(plan("claude", [], null, false), { kind: "leave" });
assert.deepEqual(plan("claude", [], { at: hours(5), ok: true }), { kind: "leave" });
assert.deepEqual(plan("claude", [], { at: hours(25), ok: true }), { kind: "run" });
assert.deepEqual(plan("claude", [], { at: hours(5), ok: false }), { kind: "run" });
assert.equal(toolUpdatesOn({}), true);
assert.equal(toolUpdatesOn({ LOKI_TOOL_UPDATES: "off" }), false);

const when = () => "today 04:00";
const line = (update: object | null, version = "2.1.356 (Claude Code)") =>
  toolVersionLine({ version, update: update && sanitizeToolUpdate(update) }, when);
assert.equal(line(null), "Version 2.1.356");
assert.equal(line(null, "codex-cli 0.98.0"), "Version 0.98.0");
assert.equal(line(null, ""), null);
assert.equal(
  line({ at: hours(0), from: "2.1.355 (Claude Code)", ok: true }),
  "Version 2.1.356, updated from 2.1.355 today 04:00",
);
assert.equal(
  line({ at: hours(0), ok: true }),
  "Version 2.1.356, newest when looked at today 04:00",
);
assert.match(
  line({ at: null, waits: "1 session working" })!,
  /when no session needs it \(1 session/,
);
assert.match(line({ at: hours(0), ok: false })!, /did not work; Loki tries again/);

assert.equal(
  toolModelsLine(["claude-opus-5-6", "sonnet", "gpt-5.2-codex"]),
  "Models: Opus 5.6, newest Sonnet, gpt-5.2-codex",
);
assert.match(toolModelsLine(["a", "b", "c", "d", "e", "f", "g"])!, /f and 1 more$/);
assert.equal(toolModelsLine([]), null);

async function main() {
  // The tool's update takes an older version away: it is put back.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tool-versions-"));
  const dir = path.join(root, "versions");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "2.1.355"), "old");
  await keepingVersions(dir, async () => {
    fs.rmSync(path.join(dir, "2.1.355"));
    fs.writeFileSync(path.join(dir, "2.1.356"), "new");
  });
  assert.deepEqual(fs.readdirSync(dir).sort(), ["2.1.355", "2.1.356"]);
  assert.equal(fs.readFileSync(path.join(dir, "2.1.355"), "utf8"), "old");
  assert.deepEqual(fs.readdirSync(root), ["versions"], "nothing else is left behind");
  await keepingVersions(path.join(root, "absent"), async () => undefined);
  fs.rmSync(root, { recursive: true });
  console.log("tool-updates: ok");
}
void main().then(() => process.exit(0));
