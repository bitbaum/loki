/**
 * A task nobody pinned to an agent does not walk into one Loki has just
 * watched run out (src/lib/dispatch-agent-route.ts).
 *
 * Live 2026-11-12: the orangecat project's agent was Grok, whose Grok Build
 * balance was used up (402 Payment Required), and every chat message to it
 * failed in fifteen seconds while Claude Code, on the same builder, answered.
 * Kickoff, Implement and the retry already routed around a spent agent; the
 * chat's path (injectPrompt with no adapter) did not.
 *
 * Run: npx tsx scripts/test/dispatch-agent-route.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentRerouteSentence, holdSentence } from "@/lib/agent-reroute";
import { launchToolState } from "@/lib/agents/launch-tool-state";
import { toolWall } from "@/lib/agents/tool-wall";
import { LAUNCH_TOOLS } from "@/lib/agents/launch-registry";
import { limitName, resetClockIn } from "@/lib/quota-reading";
import { parseToolChoicePayload } from "@/lib/runs/tool-choice-payload";
import { rankProviders, routeAroundSpent } from "@/lib/provider-switch";

let passed = 0;
const t = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
console.log("dispatch-agent-route:");

t("the sentence names both agents and says the project's agent is unchanged", () => {
  const s = agentRerouteSentence({ from: "grok", to: "claude", because: "x", why: "spent" });
  assert.match(s, /Grok/);
  assert.match(s, /Claude/);
  assert.match(s, /unchanged/);
  assert.match(s, /top up/);
  const why = { from: "grok", to: "claude", because: "x", why: "spent" as const };
  assert.match(agentRerouteSentence({ ...why, room: "62% of its limit left" }), /62% of its limit/);
});

t("a missing binary is said as such, not as a spent balance", () => {
  const s = agentRerouteSentence({
    from: "grok",
    to: "claude",
    because: "x",
    why: "not-installed",
  });
  assert.match(s, /cannot start/);
  assert.doesNotMatch(s, /run out/);
});

t("routeAroundSpent keeps the preferred agent when nothing says it is spent", () => {
  const d = routeAroundSpent({ preferred: "grok", spent: {}, options: [] });
  assert.equal(d.agent, "grok");
  assert.equal(d.rerouted, null);
});

const core = readFileSync("src/lib/inject-core.ts", "utf8");
t("injectPrompt routes only when the caller pinned no agent", () => {
  assert.match(core, /if \(!adapter\) \{\s*const routed = await agentAvoidingSpent\(/);
});
t("a rerouted run records where it came from, for the Watch page", () => {
  assert.match(core, /reroutedFrom: r\.from/);
});
const chat = readFileSync("src/app/api/conversations/[id]/messages/route.ts", "utf8");
t("the chat's dispatch reply says which agent took the task", () => {
  assert.match(chat, /inject\.body\.agentNotice/);
});

// ── R70: true states, and never another tool without the person's word ──────
const said = Date.parse("2026-12-21T12:00:00Z");
t("resets are read as the CLIs write them", () => {
  const at = (text: string) => new Date(resetClockIn(text, said)!).toISOString();
  assert.equal(at("weekly limit · resets Dec 24, 6am (UTC)"), "2026-12-24T06:00:00.000Z");
  assert.equal(at("limit · resets 3am"), "2026-12-22T03:00:00.000Z");
  assert.equal(at("resets 3:30pm (Europe/Zurich)"), "2026-12-21T14:30:00.000Z");
  assert.equal(at("resets Jan 2, 6am (UTC)"), "2027-01-02T06:00:00.000Z");
  assert.equal(resetClockIn("usage limit reached", said), null);
  assert.equal(limitName("You've hit your weekly limit"), "weekly limit");
  assert.equal(limitName(null, 300), "5-hour limit");
});
const claude = (probe: { ok: boolean; at: string; detail: string }, installed = true) =>
  toolWall(
    launchToolState({
      spec: LAUNCH_TOOLS.find((x) => x.id === "claude")!,
      entry: { id: "claude", installed, auth: "oauth", probe, healthy: false } as never,
      reported: true,
      turnedOn: ["claude"],
      machineOnline: true,
      now: said + 60_000,
    }),
    "Loki Cloud",
  );
t("an installed tool out of its limit is never called not installed", () => {
  const probe = {
    ok: false,
    at: new Date(said).toISOString(),
    detail: "You've hit your weekly limit · resets Dec 24, 6am (UTC)",
  };
  const wall = claude(probe)!;
  assert.equal(wall.block, "spent");
  assert.match(wall.because, /Out of weekly limit, back Thu 24 Dec 07:00\./);
  assert.equal(claude(probe, false)!.block, "not-installed");
  const failing = claude({ ...probe, detail: "segfault" })!;
  assert.equal(failing.block, "failing");
  assert.match(failing.because, /is installed on Loki Cloud/);
  const options = rankProviders({ current: "codex", installed: null, walls: { claude: wall } });
  assert.equal(options.find((o) => o.id === "claude")?.reason, wall.because);
});
t("a held job says what it waits for and what its buttons do", () => {
  const s = holdSentence({ meant: "claude", because: "Out.", resetsAt: null, offer: "codex" });
  assert.match(s, /Nothing was started.*Codex now.*cancels it/);
});
t("without a standing choice the job is held, on every path", () => {
  assert.match(core, /if \(routed\.hold && !params\.runId/);
  for (const file of ["src/lib/feedback/implement.ts", "src/lib/kickoff/steps.ts"])
    assert.match(readFileSync(file, "utf8"), /holdForTool\(/);
  assert.match(readFileSync("src/lib/project-retry.ts", "utf8"), /maySwitchAutomatically\(/);
});
t("a held job is read back whole or not at all", () => {
  const start = { type: "feedback", feedbackId: "1", project: "loki" };
  assert.ok(parseToolChoicePayload({ kind: "tool_choice", meant: "claude", tool: "codex", start }));
  assert.equal(
    parseToolChoicePayload({ kind: "tool_choice", meant: "claude", tool: "codex" }),
    null,
  );
});

console.log(`  ${passed} passed`);
