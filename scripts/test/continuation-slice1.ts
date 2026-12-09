/**
 * Slice 1 of continuation: one ranking, recovery clocks, per-engine models,
 * the handoff line, and a live-limit plan that does not switch on its own
 * when autopilot was not read.
 */
import assert from "node:assert/strict";
import {
  formatRecoveryCountdown,
  isSpawnBusyDetail,
  limitKind,
  parseAgentCooldown,
} from "../../src/lib/agent-cooldown";
import { incomingEnginePrompt } from "../../src/lib/session-handoff";
import { modelForAdapter, chooseSessionModel } from "../../src/lib/session-model";
import { planLimitSwitch } from "../../src/lib/live-limit";
import {
  PROVIDER_SPENT_WINDOW_MS,
  resolveNextReadyAgent,
  spentProviders,
} from "../../src/lib/provider-switch";

const NOW = Date.UTC(2026, 11, 9, 10, 0, 0);

const clock = parseAgentCooldown(
  "claude",
  "Claude usage limit reached. Your limit will reset at 9am.",
  NOW,
);
assert.ok(clock);
assert.equal(clock.estimated, false);
assert.equal(clock.recoversAt, Date.UTC(2026, 11, 10, 9, 0, 0));

const dated = parseAgentCooldown("claude", "weekly limit reached, resets Thu 10 Dec 07:00", NOW);
assert.ok(dated);
assert.equal(dated.recoversAt, Date.UTC(2026, 11, 10, 7, 0, 0));
assert.equal(formatRecoveryCountdown(dated, NOW), "Recovers in 21h");

assert.equal(limitKind("maximum context length exceeded"), "context");
assert.equal(parseAgentCooldown("claude", "maximum context length exceeded", NOW), null);
assert.equal(limitKind("runner is unavailable"), "runner");
assert.equal(isSpawnBusyDetail("spawn ETXTBSY: text file busy"), true);
assert.equal(limitKind("ETXTBSY: text file busy"), null);

const weeklyAt = NOW - 3 * 60 * 60 * 1000;
const weekly = spentProviders(
  [{ adapter: "codex", error: "weekly limit reached", startedAt: new Date(weeklyAt) }],
  NOW,
);
assert.match(weekly.codex ?? "", /hit a limit/);

const context = spentProviders(
  [
    {
      adapter: "claude",
      error: "maximum context length exceeded",
      startedAt: new Date(NOW - 60_000),
    },
  ],
  NOW,
);
assert.equal(context.claude, undefined);

const aged = spentProviders(
  [
    {
      adapter: "grok",
      error: "quota exceeded",
      startedAt: new Date(NOW - PROVIDER_SPENT_WINDOW_MS - 60_000),
    },
  ],
  NOW,
);
assert.deepEqual(aged, {});

assert.equal(modelForAdapter("codex", "opus"), undefined);
assert.equal(modelForAdapter("claude", "opus"), "opus");
// Owner prefix only — not a model name that would be passed to a CLI.
const owned = "gpt-owner";
assert.equal(modelForAdapter("codex", owned), owned);
assert.equal(modelForAdapter("gemini", owned), undefined);
const chosen = chooseSessionModel({
  adapter: "codex",
  asked: "opus",
  isOwner: false,
});
assert.equal(chosen.model, undefined);
assert.equal(chosen.source, "cli-default");

assert.equal(
  incomingEnginePrompt("  Keep the branch.  "),
  "Keep the branch.\n\nContinue the active item.",
);
assert.equal(incomingEnginePrompt("  "), "Continue the active item.");

const held = planLimitSwitch({
  text: "usage limit reached. Resets in 4h 12m.",
  agentId: "claude",
  nowMs: NOW,
  automationOn: false,
  hasDir: true,
  availableIds: ["claude", "codex"],
});
assert.deepEqual(held, { reroute: false, reason: "autopilot-off" });

const moved = planLimitSwitch({
  text: "usage limit reached. Resets in 4h 12m.",
  agentId: "claude",
  nowMs: NOW,
  automationOn: true,
  hasDir: true,
  availableIds: ["claude", "codex"],
  order: ["codex", "gemini"],
});
assert.deepEqual(moved, { reroute: true, toAgent: "codex" });

const contextStay = planLimitSwitch({
  text: "maximum context length exceeded",
  agentId: "claude",
  nowMs: NOW,
  automationOn: true,
  hasDir: true,
});
assert.equal(contextStay.reroute, false);

const soonest = resolveNextReadyAgent(
  "codex",
  ["codex", "claude", "grok"],
  {
    claude: parseAgentCooldown("claude", "Hit your 5-hour limit on this plan.", NOW)!,
    grok: parseAgentCooldown("grok", "Rate limit, try again in 25 minutes.", NOW)!,
  },
  ["claude", "codex", "grok"],
  NOW,
);
assert.deepEqual(soonest, { agentId: "grok", allCoolingDown: true });

console.log("continuation-slice1 tests passed");
