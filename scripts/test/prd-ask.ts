// "Ask the PRD" (lib/prd/ask, R5.1): the facts a question is answered from come
// from the page's own data, and an answer may not bring figures of its own.
// Run: npx tsx scripts/test/prd-ask.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { askPrompt, prdFacts, strayFigures } from "../../src/lib/prd/ask";
import { buildPrdPage } from "../../src/lib/prd/page-data";
import { parsePrd } from "../../src/lib/prd/parse";
import { splitSections } from "../../src/lib/prd/sections";

const text = readFileSync("scripts/test/fixtures/prd/sample-prd.md", "utf8");
const now = new Date("2027-01-04T12:00:00Z");
const data = buildPrdPage({
  slug: "corner-shop",
  file: "PRD.md",
  prd: parsePrd(text),
  evidence: {
    pullRequests: [],
    sessions: [
      {
        itemId: "R1",
        tab: "shop",
        state: "held",
        heldReason: "the price needs a decision",
        aiTool: "Codex",
        model: null,
        machine: "Loki Cloud",
        lastProgressAt: null,
        claimedDone: false,
      },
    ],
    walks: {},
    tests: {},
    isLive: () => null,
    batchBranch: "main",
    defaultBranch: "main",
  },
  now,
});
const items = data.phases.flatMap((p) => p.items);
const ask = (question: string, itemId?: string) =>
  prdFacts({ data, sections: splitSections(text), question, itemId, now: now.getTime() });

const facts = ask("What is stuck?");
assert.match(facts, new RegExp(`Items: ${data.counts.total} in all; 0 live`));
assert.match(facts, /Held: R1 ".+": held\. .*the price needs a decision/);
const r1 = items.find((i) => i.id === "R1")!;
const start = (r1.body ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
assert.ok(
  start.length > 0 && ask("What does r1 ask for?").includes(start),
  "a named item is quoted",
);
assert.ok(ask("What does it need?", "R1").includes(start), "and the one it is asked on");

assert.deepEqual(strayFigures("1. R1 waits.\n2. 5 items are left.", "R1 of 5"), []);
assert.deepEqual(strayFigures("R99 is done, 87 are left.", "R1 of 5"), ["R99", "87"]);

const prompt = askPrompt({
  facts: "F",
  question: "Why?",
  before: [{ role: "user", content: "What?" }],
});
assert.match(prompt, /^FACTS:\nF\nEND OF FACTS[\s\S]*Question: What\?[\s\S]*Question: Why\?$/);
console.log("prd-ask: ok");
