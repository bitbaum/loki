/**
 * A limit that will not last moves a session to a cheaper model by itself
 * only where the person allowed it, for that session alone (R86). The Claude
 * Code list is 2.1.357's own, taken on 23 Dec 2026.
 */
import assert from "node:assert/strict";
import { budgetSwitches } from "@/lib/budget-switch";
import { parseSwitchPolicy } from "@/lib/switch-policy";
import { modelEntry, toolMenu } from "@/lib/tool-menu";
import { switchModel } from "@/lib/tool-menu-drive";
import { unsentAfter } from "@/lib/unsent-input";

const CLAUDE = `  Select model
  Your pick is the default for new sessions. For other models, use --model.

    1. Default (recommended)  Opus 5.6 · For complex work and everyday tasks
    2. Opus 5.6               For complex work and everyday tasks
    3. Fable 5.2              For your toughest challenges
  ❯ 4. Sonnet 5.6 ✔           Most efficient for simpler tasks
    5. Haiku 5.5              Fastest for quick answers
    ▸  More models

  ◐ Medium effort (default) ←/→ to adjust
  ↑/↓ to navigate · s to use this session only · enter to save · esc to cancel`;
const claude = toolMenu(CLAUDE)!;
assert.equal(claude.sessionOnly, true);
assert.equal(claude.marked, 3);
assert.equal(modelEntry(claude, "haiku"), 4);
assert.equal(modelEntry(claude, "claude-haiku-5-5"), 4);
assert.equal(modelEntry(claude, "claude-haiku-4-5"), -1, "another version is another model");

const CODEX = `  Select Model and Effort
› 1. GPT-6.2-Sol (current)  Fast, go-to model.
  2. GPT-6.1-Terra          Efficient model.
  enter select · esc back`;
const EFFORT = `  Select Reasoning Level for GPT-6.1-Terra
  1. Low (default)    Fast responses
› 2. Medium           Balances speed and depth
  3. High             Greater depth
  d default · s session · esc back`;
const DONE = "› Ask Codex to do anything";

async function drive(screens: string[], to: { model: string; effort: string | null }) {
  const keys: string[] = [];
  const result = await switchModel(
    {
      read: async () => (screens.length > 1 ? screens.shift()! : screens[0]!),
      onKey: (k) => void keys.push(k),
    },
    "/model",
    to,
  );
  return { result, keys };
}

async function main() {
  // Claude Code: one list, "s" and never Enter, which would be every session.
  const one = await drive([CLAUDE, DONE], { model: "haiku", effort: null });
  assert.deepEqual(one, { result: "asked", keys: ["/model", "\r", "\x1b[B", "s"] });
  // Codex: the model, then the effort, there for this session.
  const two = await drive([CODEX, EFFORT, DONE], { model: "gpt-6.1-terra", effort: "medium" });
  assert.deepEqual(two, { result: "asked", keys: ["/model", "\r", "2", "s"] });
  // A list that can only change every session is closed, and nothing chosen.
  const old = CLAUDE.replace(" · s to use this session only", "");
  const all = await drive([old], { model: "haiku", effort: null });
  assert.deepEqual(all, { result: "every-session", keys: ["/model", "\r", "\x1b"] });
  const gone = await drive([CLAUDE], { model: "gpt-6.1-terra", effort: null });
  assert.deepEqual(gone, { result: "not-listed", keys: ["/model", "\r", "\x1b"] });
  // No list: no Esc either, which would stop the work.
  const none = await drive([DONE], { model: "haiku", effort: null });
  assert.deepEqual(none, { result: "no-list", keys: ["/model", "\r"] });

  const session = {
    tab: "heidi~11111111",
    machine: "cloud",
    provider: "codex",
    liveness: "live_pty",
    state: "waiting",
    waitingReason: null,
    unsentInput: false,
    budget: {
      line: "Codex has 18% of its limit left.",
      model: "gpt-6.1-terra",
      effort: "medium",
      lokiChose: true,
    },
  } as unknown as Parameters<typeof budgetSwitches>[0][number];
  const auto = parseSwitchPolicy({ models: { "gpt-6.1-terra": "automatic" } });
  assert.equal(budgetSwitches([session], auto).length, 1);
  assert.equal(budgetSwitches([session], parseSwitchPolicy({})).length, 0, "ask is the default");
  const not = (change: object, why: string) =>
    assert.equal(budgetSwitches([{ ...session, ...change }], auto).length, 0, why);
  not({ state: "working" }, "never in the middle of a turn");
  not({ waitingReason: "approval" }, "never over a question");
  not({ unsentInput: true }, "never over words not sent");
  not({ unsentInput: null }, "an older runner does not say");
  not({ budget: { ...session.budget!, lokiChose: false } }, "a person's own choice stays");
  const grok = { ...session, provider: "grok" };
  assert.equal(
    budgetSwitches([grok], parseSwitchPolicy({ tools: { grok: "automatic" } })).length,
    0,
    "Grok is never automatic",
  );

  // What stands in the input line, from the keys alone.
  const type = (...keys: string[]) => keys.reduce(unsentAfter, false);
  assert.equal(type("h", "i"), true);
  assert.equal(type("h", "i", "\r"), false);
  assert.equal(type("hi", "\x15"), false);
  assert.equal(type("\x1b[A", "\x1b"), false, "an arrow is not a word");
  assert.equal(type("\x1b[200~two\rlines\x1b[201~"), true, "a paste is not sent by its line ends");
  assert.equal(type("\x1b[200~two\rlines\x1b[201~", "\r"), false);
  console.log("budget-switch: ok");
}
void main();
