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

## Not built

- Handing over the **whole PRD**: the order of items, starting the next one
  when one is verified, parking an item that needs the owner.
- **The one yes** (0A.1): the signed approval row, the phone form.
- Upload or pick a PRD; the item index built by Loki.
- The release by itself when every check passes (R19, R20).
- Auto mode choosing the AI tool, model and effort for the item (R12.3 is
  rules only): the session starts on the project's AI tool.
