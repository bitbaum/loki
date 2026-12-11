# R3 — wording pass

**The pass is not done. What exists is the test that stops it getting worse.**

`scripts/test/wording.ts` counts, in every string a person can read under
`src/` (string literals, templates and JSX text of two words or more), the
phrases PRD 2.2 rules out, and pins the counts in
`scripts/test/fixtures/wording-baseline.json`. A new use fails the test;
removing one fails it until the baseline is lowered.

Counted on 2026-12-10:

| Phrase | Uses still in the app |
|---|---|
| "engine" | 50 |
| "provider" | 99 |
| "Your computer" / "This computer" | 161 |
| "the box" / "Loki's computers" | 40 |

Read these as an upper bound, not as 350 errors. The PRD forbids "Your
computer" as a **machine label**; the count also includes sentences such as
"runs on your computer", which the rule allows, and strings that go to logs or
to an agent rather than to a person. Sorting those apart is the pass itself.

Changed in this item: the Machines entry in the menu says "AI tools", not
"engines". Nothing else was reworded.

List every use: `WORDING_LIST=1 npx tsx scripts/test/wording.ts`.

Not built: the strings file (R3), the message catalogue and right-to-left
work (R3.1). The PRD page's strings are already in one file
(`src/config/prd-copy.ts`) and its styles use logical properties; a mirrored
picture is in `../R5/prd-390-dark-rtl.png`.
