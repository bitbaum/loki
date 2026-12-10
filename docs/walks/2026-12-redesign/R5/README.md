# R5 — the PRD page, read-only

What was built: a project's PRD as a checklist whose every status comes from
evidence (PRD 9A), on a new **PRD** tab of the project page, behind
`GET /api/v1/projects/:id/prd`.

## How these pictures were made

`WALK_DIR=docs/walks/2026-12-redesign/R5 npx tsx scripts/test/prd-page-browser.ts`

The lane that built this has no database, so the signed-in app could not be
run. The pictures are the page's real components with the app's real
stylesheet in a headless browser, fed the fixture PRD
(`scripts/test/fixtures/prd/sample-prd.md`) and fixture evidence. Every name
and number in them is fixture data ("Corner shop"), not a measurement of
anything. The same script is the page's browser test: it asserts the statuses,
no sideways scroll from 360 px, 44 px rows, the item sheet and the tab's four
states.

Not walked: the page inside the signed-in app, on a real phone. That needs a
running Loki with a database.

## Pictures

- `prd-390-dark.png`, `prd-1280-dark.png` — the two the PRD asks for
- `prd-360-dark.png`, `prd-768-dark.png`, `prd-1920-dark.png`, `prd-390-light.png`, `prd-1280-light.png`
- `prd-390-dark-rtl.png` — mirrored
- `prd-item-390-dark.png`, `prd-item-1280-dark.png` — an item opened
- `prd-nothing-built-390-dark.png` — a PRD nobody has built from yet
- `prd-state-none-…`, `prd-state-norepo-…`, `prd-state-down-…` — no PRD, no repository, repository unreadable

## What is true of the real PRD today

Read live from the mirror on 2026-12-10 with the private PRD file: version
5.1, 62 items, batch branch `next`, every item **Not started**, next item
R0.0. That is correct: nothing of this build has been pushed.

## Not in this item

- "Live" needs the production build's commit; nothing reads it yet, so the
  page says an item is Verified at most.
- Sessions are not yet linked to items (R5.2).
- "Ask the PRD" (R5.3), suggestions (R5.4), share link (R5.5).
