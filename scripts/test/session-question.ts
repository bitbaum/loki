/**
 * The question on a session's screen and its answers (R56).
 *
 * Run: npx tsx scripts/test/session-question.ts
 */
import assert from "node:assert/strict";
import { menuChoice, sameQuestion, sessionQuestion } from "@/lib/session-question";
import { waitingSessionItems } from "@/lib/inbox/list";

const codex = sessionQuestion(`• Working on the fix

  Allow GitHub to create a Git tree?
  repository: bitbaum/loki
› 1. Yes, proceed (y)
  2. Yes, and don't ask again for this tool (p)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel`);
assert.ok(codex);
assert.ok(codex.lines.includes("Allow GitHub to create a Git tree?"));
assert.deepEqual(
  codex.choices.map((c) => [c.label, c.keys]),
  [
    ["Yes, proceed", "y"],
    ["Yes, and don't ask again for this tool", "p"],
    ["No, and tell Codex what to do differently", "\x1b"],
  ],
);

const claude = sessionQuestion(`╭──────────────╮
│ Bash command │
│ rm -rf .next │
│ Do you want to proceed? │
│ ❯ 1. Yes │
│   2. No, and tell Claude what to do differently (esc) │
╰──────────────╯`);
assert.deepEqual(
  claude?.choices.map((c) => c.keys),
  ["1", "\x1b"],
);
assert.ok(!sameQuestion(codex, claude));

assert.equal(sessionQuestion("I did three things:\n1. Fixed it\n2. Tested it\n> "), null);
assert.equal(
  sessionQuestion(
    "Do you want to proceed?\n1. Yes\n2. No\n" +
      Array.from({ length: 6 }, (_, i) => `later ${i}`).join("\n"),
  ),
  null,
  "a question the session got past is not asked again",
);

// One tap to a cheaper model picks it from the tool's own list (R86).
const list = `Select Model and Effort
› 1. gpt-6.2-sol (current)  Strongest
  2. gpt-6.2-terra          Cheaper, fast
  3. gpt-6.2-terra-mini     Cheapest
  Press enter to confirm or esc to go back`;
assert.equal(menuChoice(list, "gpt-6.2-terra")?.keys, "2");
assert.equal(menuChoice(list, "gpt-7"), null);
assert.equal(sessionQuestion(list), null, "a list the person opened is not a question");

const session = (waitingReason: string) => ({
  id: "cloud:loki",
  tab: "loki",
  machine: "cloud",
  projectKey: "loki",
  title: null,
  state: "waiting",
  waitingReason,
  lastOutputAt: null,
  openUrl: "https://x.example/terminal?tab=loki",
});
const items = waitingSessionItems([session("permission"), session("sign_in")], (n) => n, "now");
assert.deepEqual(items[0]!.session, { tab: "loki", channel: "cloud" });
assert.equal(items[1]!.session, undefined, "a sign-in is done in the terminal");
console.log("session-question: ok");
