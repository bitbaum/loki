# R21 — context packet

Built: the assembler (`src/lib/context-packet/assemble.ts`). Parts in the
PRD's priority order; a token budget met by dropping whole parts from the
bottom, never half a line; a last line naming what was left out; the compact
header (parts 1 to 4, a quarter of the budget) for a custom prompt; text from
outside the owner's account fenced with the existing helper, the standing
sentence first; a model's guess written as "proposed, not confirmed by the
owner"; a handoff marked "may be stale" when old or naming an unknown commit;
a report of size, parts, read times and what was dropped, for the run record.

Tests: `scripts/test/context-packet.ts`, passing: never over budget while more
than the first part remains, kept parts are whole and are a prefix of the
priority order, a fence cannot be closed from inside, confirming removes the
"proposed" mark, the same parts give the same packet for every dispatch kind.

**Token counts are an estimate** (characters over four). Loki has no tokenizer
per AI tool; the report says "estimate".

**Not built:**
- **Nothing uses it yet.** Dispatch still builds its prompt from the dossier
  cut at 9,000 characters; a custom prompt still gets no project context; a
  tool switch still starts the new tool with nothing.
- **The first step the PRD asks for: measuring today's packets** so the owner
  can set the budget. That needs real projects in a database. No budget number
  is proposed here because none was measured.
- Provenance values on project fields and the Overview's Confirm control.
- OrangeCat hand-off v2.
- Snapshot tests per dispatch kind against real prompts, and the eval cases.
- The continuation excerpt as a database row (the D11 migration).

## The first step: measure today's packets (11 Dec)

The PRD's first step for this item is "measure and record the size of today's
packets so G can set the budget". Every dispatch already keeps the prompt it
sent, so the measure is a read of those, by kind of work:

    npx tsx scripts/prd-context-sizes.ts 30

It prints, per kind and for all kinds, how many prompts were sent and their
size in estimated tokens (half at most, nine in ten at most, the largest). It
prints sizes only, never a prompt's text, and changes nothing
(`src/lib/context-packet/sizes.ts`; test `context-packet-sizes`).

**Not measured yet.** This build ran it against a scratch database only,
which has no prompts. The figures G needs come from production, and reading
production is not this session's to do: whoever may read it runs the one
line above and puts the table here.
