import assert from "node:assert/strict";
import { buildLaunchMachine } from "@/lib/agents/launch-options";
import { asksForPin, detectSessionWaiting } from "@/lib/agents/session-steering";
import { engineLimit } from "@/lib/handoff/limit-screen";
import { handoffContext } from "@/lib/handoff/plan";
import { successorBrief } from "@/lib/handoff/successor-brief";
import { pickLaunchTool } from "@/lib/agents/launch-registry";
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
]) {
  assert.deepEqual(engineLimit(engine!, "reported-model", text!, now), {
    engine,
    model: "reported-model",
    until: Date.parse(reset!),
  });
}
assert.equal(engineLimit("claude", null, "Look for this: You've hit your weekly limit", now), null);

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
assert.match(transcriptActivity([], now, true, "Codex", "sign_in").label ?? "", /^Needs G/);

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
assert.match(needsPin?.reason ?? "", /^Needs G: enter the sign-in code/);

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
