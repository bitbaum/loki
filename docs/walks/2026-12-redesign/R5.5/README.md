# R5.5 — PRD suggestions from the build

State: **started**.

## Built

- **A build writes its suggestions in one file** beside its status list:
  `docs/walks/<set>/PRD-SUGGESTIONS.md`, a numbered list, each with its
  reason (`src/lib/prd/suggestions.ts` reads it).
- **The PRD page shows them** under "Suggestions from the build · N", each
  opening to its reason, with the rule above them: none changes the PRD; to
  accept one the owner changes the PRD in a new version; one that is not
  answered changes nothing and holds nothing up.
- This build's own suggestions are in `../PRD-SUGGESTIONS.md` (14 so far).

Tests: `prd-suggestions` (the reader), `prd-truth-browser` (the group on the
page, opening one).

## Not built

- A separate review session that compares the PRD with what was built.
- The Suggestions group in the Inbox.
- Accepting one from the page (a pull request that makes a new PRD version,
  the old one kept, the phase briefs made again).
- A suggestion shown on the items it names.
