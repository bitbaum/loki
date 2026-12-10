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
