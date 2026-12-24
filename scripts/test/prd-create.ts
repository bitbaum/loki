// Creating and changing a PRD from Loki (lib/prd/create; redesign PRD 9A.2,
// items R5.4 and R5.7): what the session is told. Pure.
import assert from "node:assert/strict";
import {
  PRD_WORDS_MAX,
  REVIEW_PASSES,
  changePrdPrompt,
  createPrdPrompt,
  prdSlug,
  prdWhen,
  reviewPrdPrompt,
} from "../../src/lib/prd/create";
import { parsePrd } from "../../src/lib/prd/parse";

assert.equal(prdSlug("Heidi's checkout"), "heidis-checkout");
assert.equal(prdSlug("  Zürich: Öffnungszeiten!  "), "zurich-offnungszeiten");
assert.equal(prdSlug("???"), "");
const saidAt = new Date("2026-12-11T07:45:00Z");
assert.equal(prdWhen(saidAt), "11 Dec 2026, 08:45 Europe/Zurich");

const words = "I want people to pay in one tap.\nNo account needed. It must work on a phone.";
const prompt = createPrdPrompt({
  project: "Heidi",
  title: "Heidi's checkout",
  words,
  saidAt,
  batchBranch: "next",
});

// The owner's words, every line, verbatim, with when they were said.
assert.ok(
  prompt.includes(
    "> I want people to pay in one tap.\n> No account needed. It must work on a phone.",
  ),
);
assert.match(prompt, /The owner's own words, said 11 Dec 2026, 08:45 Europe\/Zurich\./);
assert.match(prompt, /verbatim, with that time, and never replace them with a paraphrase/);
// Where it goes, and that it is a PRD and not a build.
assert.match(
  prompt,
  /^Write a PRD for Heidi: "Heidi's checkout"\. Write it now, as version 1; do not start building anything\./,
);
assert.match(prompt, /Save it as docs\/prd\/heidis-checkout\/PRD\.md\./);
// It does not wait on the person, and marks what it assumed.
assert.match(prompt, /Do not wait for answers: whatever you assume, mark "proposed"/);
// It arrives as a draft pull request, and is never merged by the session.
assert.match(
  prompt,
  /Open a draft pull request into next with only that file, titled "\[PRD\] Heidi's checkout"\. Do not merge it\.$/,
);
// It fits what the steer route takes, with the longest words the form allows.
const longest = createPrdPrompt({
  project: "A project with a long name",
  title: "t".repeat(80),
  words: "w".repeat(PRD_WORDS_MAX),
  saidAt,
  batchBranch: "next",
});
assert.ok(longest.length <= 4000, `the longest instruction is ${longest.length} characters`);

// ── A PRD written to the shape the instruction states is read by the page ───
const written = `# Heidi's checkout

**Version 1**, 11 Dec 2026, 08:45 Europe/Zurich: the first draft.

## 1. The owner's words
> I want people to pay in one tap.

## 10. Plan

### Phase 0: the till
- **R1** One tap to pay.
- **R2** A receipt by mail.

## 12. Decisions

| # | Decision | Recommendation | Why |
|---|---|---|---|
| D1 | Card or TWINT first | **TWINT** | proposed: most of the visitors are in Switzerland |

## Appendix D: item index

| ID | Phase | Item | Sections it needs | Mockups | Tests and evidence | Stop |
|---|---|---|---|---|---|---|
| R1 | 0 | One tap to pay | 4 | — | a payment in the test mode | — |
| R2 | 0 | A receipt by mail | 4 | — | the mail in the outbox | — |
`;
const parsed = parsePrd(written);
assert.equal(parsed.version, "1");
assert.deepEqual(
  parsed.items.map((i) => i.id),
  ["R1", "R2"],
);
assert.equal(parsed.decisions.length, 1);
assert.deepEqual(
  parsed.problems,
  [],
  "the shape the instruction states has nothing the page cannot read",
);
// And the instruction does state that shape.
for (const part of [
  "**Version 1**",
  'starts "Appendix D"',
  "ID | Phase | Item | Sections it needs | Mockups | Tests and evidence | Stop",
  "# | Decision | Recommendation | Why",
  '"### Phase 0: <name>"',
])
  assert.ok(prompt.includes(part), `the instruction states: ${part}`);

// ── Changing a PRD: a new version, through a pull request ───────────────────
const change = changePrdPrompt({
  slug: "heidis-checkout",
  version: "1",
  section: "12. Decisions",
  words: "TWINT first. Cards later.",
  saidAt,
  batchBranch: "next",
});
assert.match(
  change,
  /^Change the PRD "heidis-checkout" \(now version 1\), in or around its section "12\. Decisions"\. Change only the PRD; do not build anything\./,
);
assert.ok(change.includes("> TWINT first. Cards later."));
assert.match(change, /Make it a new version: keep the earlier file beside it under versions\//);
assert.match(change, /add one line to PRD-CHANGES\.md \(newest first\), with the time/);
assert.match(
  change,
  /where they leave something open, add a decision with your recommendation instead of deciding it/,
);
assert.match(change, /Do not merge it\.$/);
assert.ok(
  changePrdPrompt({
    slug: "s".repeat(60),
    version: "12.3",
    section: "x".repeat(120),
    words: "w".repeat(PRD_WORDS_MAX),
    saidAt,
    batchBranch: "next",
  }).length <= 4000,
);
// With no version and no section it still reads as a sentence.
assert.match(
  changePrdPrompt({
    slug: "p",
    version: null,
    section: null,
    words: "x",
    saidAt,
    batchBranch: "next",
  }),
  /^Change the PRD "p"\. Change only the PRD/,
);
// A review is several passes, each with its own question, and comes back as a
// change does: a new version, nothing built, and it fits in what a session takes.
const review = (words: string, keptPrivate = false) =>
  reviewPrdPrompt({ slug: "p", version: "3", words, saidAt, batchBranch: "next", keptPrivate });
for (const pass of REVIEW_PASSES) assert.ok(review("").includes(pass));
assert.match(review(""), /^Review the PRD "p" \(now version 3\)/);
assert.match(review(""), /Make it a new version/);
assert.ok(!review("").includes("owner's own words"), "no quote where nothing was said");
assert.ok(review("Mostly the money part.").includes("> Mostly the money part."));
assert.ok(review("w".repeat(PRD_WORDS_MAX)).length <= 4000);
assert.ok(review("w".repeat(PRD_WORDS_MAX), true).length <= 4000);
assert.match(
  createPrdPrompt({ project: "p", title: "t", words: "w", saidAt, batchBranch: "next" }),
  /"not drawn"/,
);
console.log("prd-create: ok");
