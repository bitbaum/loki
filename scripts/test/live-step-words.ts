// What an AI chat says it is doing (lib/loki/step-words; redesign PRD 6.2.1,
// R14.1): plain words, never a raw tool name, the generic line last. Pure.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  NEXT_ROUND_STEP,
  TOOL_STEP_WORDS,
  UNNAMED_TOOL_STEP,
  liveStepWords,
  toolStepWords,
} from "../../src/lib/loki/step-words";
import { LOKI_STATUS_COPY } from "../../src/lib/loki/stream";

// Every tool Loki's chat can call has a phrase of its own.
const dir = join(__dirname, "../../src/lib/agent/tools");
const names = new Set<string>();
for (const file of readdirSync(dir)) {
  for (const m of readFileSync(join(dir, file), "utf8").matchAll(/^\s*name: "([a-z_]+)"/gm)) {
    names.add(m[1]!);
  }
}
assert.ok(names.size >= 20, `the tools were found (${names.size})`);
const missing = [...names].filter((name) => !(name in TOOL_STEP_WORDS));
assert.deepEqual(missing, [], "a tool with no phrase would read as 'Looking something up'");

// Plain words: a verb phrase, no raw name, no id, no path, nothing generic.
for (const [name, words] of Object.entries(TOOL_STEP_WORDS)) {
  assert.match(words, /^[A-Z][a-z]+ing /, `${name}: starts with what it is doing`);
  assert.doesNotMatch(words, /_|\/|\bid\b|Running|Thinking|Working on it/, name);
  assert.ok(!words.toLowerCase().includes(name.replace(/_/g, " ")), `${name}: not its own name`);
  assert.ok(words.length <= 48, `${name}: short enough for one line`);
}
// A tool nobody named yet still never shows its raw name.
assert.equal(toolStepWords("brand_new_tool"), UNNAMED_TOOL_STEP);

const facts = { status: null, runningTools: [] as string[], round: 0, answering: false };
// Before anything is known: the most specific true thing.
assert.equal(liveStepWords(facts), "Reading your message");
// A named stage wins.
assert.equal(
  liveStepWords({ ...facts, status: "reading-records", round: 1 }),
  "Reading your records",
);
// The generic stage never hides a running tool.
assert.equal(
  liveStepWords({ ...facts, status: "thinking", round: 1, runningTools: ["list_projects"] }),
  "Looking through your projects",
);
// The newest running tool is the current step.
assert.equal(
  liveStepWords({ ...facts, round: 1, runningTools: ["list_projects", "read_website"] }),
  "Reading a web page",
);
// The answer arriving, and a further pass after tools.
assert.equal(liveStepWords({ ...facts, round: 1, answering: true }), "Writing the answer");
assert.equal(liveStepWords({ ...facts, round: 2 }), NEXT_ROUND_STEP);
// The generic line only when nothing more specific is known.
assert.equal(liveStepWords({ ...facts, status: "thinking", round: 1 }), LOKI_STATUS_COPY.thinking);
for (const known of [
  { ...facts, round: 1, runningTools: ["list_goals"] },
  { ...facts, round: 1, answering: true },
  { ...facts, status: "dispatching" as const, round: 1 },
]) {
  assert.doesNotMatch(liveStepWords(known), /^(Thinking|Working on it)$/);
}
console.log("live-step-words: ok");
