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

## Signed-in walk, 10 Dec (second session)

The page was walked inside the signed-in app, run on this machine against a
scratch database with the fixture owner (`scripts/prd-fixture-accounts.ts`)
and the real redesign PRD read from the private folder. Not production.

- `app-prd-390-dark.png`, `app-prd-390-light.png`: the PRD tab on the project
  page, 62 items, 0 verified.
- `app-prd-report-390-dark.png`: "What the session says", the first session's
  own handoff, word for word, marked as not checked.
- `app-prd-item-390-dark.png`: an item's sheet.
- `app-prd-1280-dark.png`: the checklist on a wide window.

What the walk found and this change fixed:

- On a wide window the checklist's titles were squeezed to one letter a line
  whenever a row had chips. The layout was sized by the window; inside the app
  the sidebar and the page's own width take from it. It is now sized by the
  room the page has.
- The filter buttons were 32 px tall. They are 44 px now.
- A session's "next" line is a queue. Only the first item it names shows
  "A session is working on it"; the rest stay Not started.

What it needs to be usable in production (not done here; none of it is mine
to do):

1. This branch released. It is local only while the push address is frozen.
2. `LOKI_PRD_PRIVATE_ROOT` set on the server to a folder that holds
   `loki/loki-redesign/LOKI-REDESIGN-PRD.md`, for as long as the PRD is kept
   out of the repository. Once the PRD is committed on `next`, nothing is set.
3. The project's repository address filled in on the Loki project.

With those, every status is still Not started until work merges into `next`
with its item ID: a local branch is invisible to the page by design. The
session card is what shows progress in the meantime.
