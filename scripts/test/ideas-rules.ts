/**
 * An idea said in a chat is kept as an idea; a question about one is not (R30).
 * Run: npx tsx scripts/test/ideas-rules.ts
 */
import assert from "node:assert/strict";
import { ideaTitle, saysIdea } from "../../src/lib/ideas/rules";

for (const yes of [
  "Idea: a page where clients pay",
  "idea, a page where clients pay",
  "Loki, idea: a page where clients pay",
  "I have an idea, let clients pay on the site",
  "I just had another idea for the start page",
  "Save this idea: clients pay on the site",
  "Idee: Kunden bezahlen auf der Seite",
  "Ich habe eine Idee: Kunden bezahlen auf der Seite",
])
  assert.equal(saysIdea(yes), true, yes);
for (const no of [
  "Do you have an idea why the build failed?",
  "What a good idea",
  "Any idea?",
  "I have an idea",
  "I have no idea what this does",
  "Build the idea we talked about",
  "ideally the button is blue and large",
])
  assert.equal(saysIdea(no), false, no);

assert.equal(ideaTitle("Idea: clients pay online. Then we send a bill."), "clients pay online");
assert.equal(ideaTitle("  two\n lines  here "), "two lines here");
assert.equal(ideaTitle("x".repeat(300)).length, 120);
console.log("✓ ideas: kept when said as one, titled by their first sentence");
