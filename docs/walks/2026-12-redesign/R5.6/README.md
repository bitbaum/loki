# R5.6 — the PRD page tells the truth and shows the whole PRD

Added to the PRD in version 5.5 (10 Dec, 23:18), from G looking at the live
page. State: **five of six points built**; changing the PRD from the page is
not (it comes with R5.7).

| Point | State | What it is now |
|---|---|---|
| 1. Time | Done | The version line shows the date with its time ("PRD · v5.9 · 10 Dec 2026, 23:32"). It was cut at the first comma |
| 2. Live | Done in code | The page reads the build it is served from (`.build-ref`, the same file the health endpoint reads) and the commits on the branch production is built from. An item is Live when it is verified and its commit is in that build. A merged item that production already runs says so ("In the production build") even while proof is missing. Unknown is never yes |
| 3. Progress in flight | Done | A merge on `main` counts as merged, and says where ("PR #1801 merged into main"). The most recently updated unmerged branches have their commits read: an item a commit names (`[R7] …`) is In progress, carried by that branch. The build's own status list is read from that branch and shown as the build's own account, not checked, changing no status |
| 4. Missing file | Done | When the private PRD folder set for the server is gone, or holds no file that can be read, the page says "The PRD file could not be read" with where it looked, and that this is not "no PRD" |
| 5. Read the whole PRD | Done | "Read the full PRD" opens the document's sections; one section on screen at a time, as written (`GET /api/v1/projects/:id/prd?section=n`). An item does not link to the sections it cites yet |
| 6. Change the PRD in Loki | Not built | With R5.7 |

## Checked against the real thing

With the real PRD file and the live source mirror, on 10 Dec at about 23:55:
version 5.9 with its time; 68 items; **R5 Built** ("PR #1801 merged into
main", walk saved, "Tests not run on this commit": the mirror holds no check
result for that commit); **14 items In progress**, carried by the build
branch (R0.0, R0.4, R0.5, R0.6, R1, R1.1, R2, R3, R4, R4.1, R6, R21, R12.1,
R12.3: what was pushed at that time); the status list read from the branch.
Live could not be seen from a laptop: only the server knows the build it
runs.

Tests: `prd-truth` (the rules), `prd-truth-browser` (pictures here),
`prd-load`, `prd-status`, `prd-page-browser`.

## What G will see once this is released

- Not all grey: the items this build has pushed are In progress, and R5 is
  Built, with "In the production build" beside it.
- R5 becomes **Live** when a check result for its merge commit exists on the
  mirror and passes. Today there is none, so it stays Built. That is the
  evidence rule working, not a bug; if checks on `main` are meant to count
  without a recorded status, that is a rule for G to change.
