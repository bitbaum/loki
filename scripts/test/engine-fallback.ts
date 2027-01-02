import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { noteEngineReset, resetForEngine } from "../../desktop/src/main/engine-resets";
import assert from "node:assert/strict";
import { buildLaunchMachine } from "@/lib/agents/launch-options";
import { asksForPin, detectSessionWaiting } from "@/lib/agents/session-steering";
import { engineLimit } from "@/lib/handoff/limit-screen";
import { handoffContext } from "@/lib/handoff/plan";
import { HANDOFF_DIFF_PATHS, successorBrief } from "@/lib/handoff/successor-brief";
import { pickLaunchTool, sessionEngineOrder } from "@/lib/agents/launch-registry";
import { transcriptActivity } from "@/lib/terminal-conversation";

const now = Date.parse("2026-12-29T14:00:00Z");
for (const [engine, text, reset] of [
  ["claude", "You've hit your weekly limit - resets Dec 31, 7am (UTC)", "2026-12-31T07:00:00Z"],
  ["claude", "You've hit your weekly limit - resets Dec 31", "2026-12-31T00:00:00Z"],
  ["codex", "■ You've hit your usage limit. Try again at 3:05 PM (UTC).", "2026-12-29T15:05:00Z"],
  [
    "gemini",
    "Error: You have exhausted your capacity. Retry in 1h 12m 4s.",
    "2026-12-29T15:12:04Z",
  ],
  ["codex", "You've hit your usage limit. Try again at 23:20.", "2026-12-29T23:20:00Z"],
  ["claude", "You've hit your weekly limit · resets Thu 07:00", "2026-12-31T07:00:00Z"],
  [
    "gemini",
    "You have exhausted your capacity on this model. Your quota will reset after 12m4s.",
    "2026-12-29T14:12:04Z",
  ],
  [
    "grok",
    "402 Payment Required: Grok Build usage balance exhausted. Try again at 3:05 PM.",
    "2026-12-29T15:05:00Z",
  ],
]) {
  assert.deepEqual(engineLimit(engine!, "reported-model", text!, now), {
    engine,
    model: "reported-model",
    until: Date.parse(reset!),
  });
}
assert.equal(engineLimit("claude", null, "Look for this: You've hit your weekly limit", now), null);

assert.deepEqual(sessionEngineOrder(), ["claude", "codex", "gemini", "grok"]);
assert.deepEqual(sessionEngineOrder(["cursor", "gemini", "codex"]), [
  "gemini",
  "codex",
  "claude",
  "grok",
]);
assert.equal(pickLaunchTool([{ id: "cursor", startable: true }], "cursor"), "");

const originalState = process.env.LOKI_STATE_DIR;
const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "loki-engine-resets-"));
try {
  process.env.LOKI_STATE_DIR = stateDir;
  const file = path.join(stateDir, "engine-resets.json");
  const until = Date.now() + 60_000;
  // Virgil #190 stores plain engine keys mapped to epoch milliseconds.
  fs.writeFileSync(file, JSON.stringify({ "claude-cli": until }));
  assert.equal(resetForEngine("claude", "test-model"), until);
  assert.equal(resetForEngine("claude"), until);
  noteEngineReset({ engine: "grok", model: "test-model", until });
  assert.equal(resetForEngine("grok", "test-model"), until);
  assert.equal(resetForEngine("grok", "other-model"), null);
  const recorded = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  assert.equal(recorded["claude-cli"], until);
  assert.equal(recorded["grok-cli:test-model"], until);
  const checkout = path.join(stateDir, "checkout");
  fs.mkdirSync(path.join(checkout, "nested"), { recursive: true });
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", checkout, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  git("init");
  for (const name of [
    ".npmrc",
    ".env.local",
    "archive.p12",
    "nested/id_test",
    "nested/Credentials.json",
    "nested/access-token.txt",
    "nested/change.ts",
  ]) {
    fs.writeFileSync(path.join(checkout, name), "fixture");
  }
  git("add", "--force", ".");
  assert.equal(
    git("diff", "--cached", "--name-only", "--", ...HANDOFF_DIFF_PATHS).trim(),
    "nested/change.ts",
  );
} finally {
  if (originalState === undefined) delete process.env.LOKI_STATE_DIR;
  else process.env.LOKI_STATE_DIR = originalState;
  fs.rmSync(stateDir, { recursive: true, force: true });
}

const tools = [
  { id: "claude", startable: true, left: 0 },
  { id: "codex", startable: false, state: "needs_g" },
  { id: "gemini", startable: true },
];
assert.equal(pickLaunchTool(tools), "gemini");
assert.equal(
  pickLaunchTool([{ id: "claude", startable: true }, ...tools.slice(1)], null, [
    "gemini",
    "claude",
  ]),
  "gemini",
);
assert.equal(transcriptActivity([], now, true, "Claude Code", "limit").working, false);
assert.match(transcriptActivity([], now, true, "Codex", "sign_in").label ?? "", /^Needs you/);

const pinPrompt = "Enter the PIN";
assert.equal(asksForPin(pinPrompt), true);
assert.equal(detectSessionWaiting("codex", pinPrompt), "sign_in");
const machine = buildLaunchMachine({
  id: "cloud",
  connected: true,
  allowed: true,
  turnedOn: ["codex"],
  now,
  snapshot: {
    channel: "cloud",
    observedAt: new Date(now),
    panes: [{ agentCli: "codex", waiting: "sign_in", needsPin: true }],
  },
});
const needsPin = machine.tools.find((tool) => tool.id === "codex");
assert.equal(needsPin?.startable, false);
assert.match(needsPin?.reason ?? "", /^Needs you: enter the sign-in code/);

const fakeToken = ["ghp", "abcdefghijklmnopqrstuvwxyz0123456789"].join("_");
const context = {
  request: `Fix checkout. token=${fakeToken}`,
  itemIds: [],
  moves: false,
  fromMachineName: "Cloud",
};
const withoutScreen = handoffContext({
  ...context,
  remembered: { excerptKind: "screen", excerpt: "PRIVATE TERMINAL SCREEN" },
});
const brief = successorBrief(withoutScreen, "feature", `+API_KEY=${fakeToken}`);
assert.ok(brief.includes("Fix checkout"));
assert.ok(brief.includes("Current branch: feature"));
assert.ok(!brief.includes(fakeToken));
assert.ok(!brief.includes("PRIVATE TERMINAL SCREEN"));
const messages = handoffContext({
  ...context,
  remembered: { excerptKind: "conversation", excerpt: "Agent: checkout is ready" },
});
assert.ok(messages.includes("Agent: checkout is ready"));

console.log("engine fallback fixtures passed");
