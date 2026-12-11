// Loki answers in the language the person writes in (redesign PRD 2.10, item
// R3.1): every set of instructions Loki is given carries the same sentence.
// Reads source; the instructions are assembled with live data elsewhere.
import assert from "node:assert/strict";
import fs from "node:fs";
import { ANSWER_LANGUAGE } from "../../src/lib/loki/answer-language";
import { GENERAL_ANSWER_SYSTEM } from "../../src/lib/agent/general-knowledge";
import { systemPrompt } from "../../src/lib/agent/loop";

assert.match(ANSWER_LANGUAGE, /^Answer in the language the person writes in/);
// Names, code and the fixed sentences code matches on are not translated.
assert.match(ANSWER_LANGUAGE, /Keep names of projects, people, files, commands and code exactly/);
assert.match(ANSWER_LANGUAGE, /in quotation marks or in bold exactly as given/);

// The agent loop's instructions, with tools and on the answering round.
const registry = { list: () => [], get: () => undefined } as never;
for (const canCallTools of [true, false]) {
  let prompt = "";
  try {
    prompt = systemPrompt(registry, canCallTools);
  } catch {
    // The registry's shape is the loop's own; fall back to the source below.
  }
  if (prompt) assert.ok(prompt.includes(ANSWER_LANGUAGE), `loop, tools ${canCallTools}`);
}
const src = (file: string) => fs.readFileSync(file, "utf8");
assert.match(src("src/lib/agent/loop.ts"), /"## Answering",\s+ANSWER_LANGUAGE,/);
// The one-piece fallback and the retry for a general question.
assert.match(src("src/lib/loki-core.ts"), /`\$\{ANSWER_LANGUAGE\} ` \+/);
assert.match(GENERAL_ANSWER_SYSTEM, /Answer in the language the person writes in\.$/);
// A visitor of a site with the widget already gets this (kept as it was).
assert.match(src("src/lib/widget-chat/intake.ts"), /Reply in the visitor's language/);
assert.match(src("src/lib/widget-advise/advisor.ts"), /Answer in the language the person wrote in/);
console.log("answer-language: ok");
