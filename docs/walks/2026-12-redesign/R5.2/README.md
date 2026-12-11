# R5.2 — hand over a PRD

State: **started**. One item can be handed over from the PRD page; the whole
PRD, the one yes and the release by itself cannot.

## Built

- **"Start a session for this item"** on an item's sheet, while nothing is
  linked to the item and for someone who may start work on the project. It
  starts one session in the project's tab, told to build that item and
  nothing else (`src/lib/prd/start.ts`): the item's own words from the PRD,
  its sections, its tests and evidence, the ID in every commit subject and
  the pull request's title, where its walk goes, and to check the PRD's
  version before it starts and before it says done.
- The run is **marked as a PRD build** for that item
  (`prd: { slug, item }` on `POST /api/control/tab-inject`), so it is told it
  ships as a draft into `next`, never a merge, and **the watchdog resumes it
  if it stalls** (R0.5 part 2).
- The page shows the session on its item ("A session is working on it" or
  "A session is open on it", with its AI tool, model and machine), read from
  the runs that carry the item. A run is evidence a session is on the item,
  never that the item is done.

Tests: `prd-start` (what the session is told; runs as sessions),
`prd-truth-browser` (the button, the request it sends, and that an item with
work linked is not offered a second session).

- **The order of a whole PRD, as a rule** (`src/lib/prd/handover.ts`, test
  `prd-handover`): which item starts next (the first, in the index's order,
  that nothing links to), one at a time until capacity allows more; and the
  PRD's rule for a question the build cannot answer (0A.2, step 5): the item
  is set aside for the owner, the items whose own text names it wait, and
  the rest goes on. It also says when only the owner can move the build on.
- **On the page:** "Set aside for you: R12 (it is waiting for an answer from
  you). R12.1, R12.2 wait on that; the rest goes on." It appears when an item
  is held (`prd-page-browser`).

## Not built

- **Starting the next item by itself.** The rule says what would start; no
  code starts it. That needs the PRD to be handed over (the one yes, below):
  until someone has said yes to a PRD there is nothing that may be started
  without asking.
- **The one yes** (0A.1): the signed approval row, the phone form.
- Upload or pick a PRD; the item index built by Loki.
- The release by itself when every check passes (R19, R20).
- Auto mode choosing the AI tool, model and effort for the item (R12.3 is
  rules only): the session starts on the project's AI tool.
