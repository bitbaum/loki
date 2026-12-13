# R21.1 — dated context

Added to the PRD in versions 5.6 and 5.8 (10 Dec, 23:25 and 23:24). State:
**mostly built**; the two parts that reach outside the profile are not.

## Built

- **Every profile line an AI tool receives carries its dates**
  (`src/lib/context-packet/dated.ts`, used by the project dossier): "changed
  27 Jun 2026, 14:02", and "reviewed …" when someone confirmed it later.
- **Old and unreviewed is marked "may be stale"**: not changed or reviewed
  for 30 days (the PRD's proposal, one constant; the owner sets it). Nothing
  is deleted. A line with no date at all is marked too.
- **Newer wins, said once above the lines**: the packet tells the AI tool to
  follow a newer dated source (a PRD, a merged change, a newer handoff, the
  owner's latest words) where it disagrees with an older line.
- **Reviewed is separate from changed**: `attributes.reviewed_at`, an
  additive column (migration `0149`, tried on a scratch database).
  `PATCH /api/projects/:id/attrs` marks one field reviewed now and leaves its
  text and its changed date alone.
- **Fixing it is one click, on the profile** (`ProjectStaleFields`, on the
  project's Overview): one count ("3 fields may be stale"), each field with
  its dates and three actions, Still true, Update and Remove, and "Review
  all", which walks them one at a time. Same on phone and desktop; no
  settings page.

## The PRD's acceptance

| Acceptance | Covered by |
|---|---|
| The assembled packet shows a date on every profile line | `dated-context-db` (against a scratch database) |
| The June fields are marked may be stale | `dated-context-db`, `dated-context` |
| A field marked reviewed gets the review date without changing its text | `dated-context-db` (text and changed date compared before and after) |
| One click on "Still true" removes the mark and records the review time | `stale-fields-browser` (the request sent), `dated-context-db` (what it stores) |
| "Review all" clears the count | `stale-fields-browser` |

Pictures: `stale-390-dark.png`, `stale-1280-dark.png` (fixture data shaped
like the Loki profile the PRD describes).

## Not built

- **Dates on the other parts of the packet**: the project brief and
  resources have no date of their own in the data; the handoff already shows
  its time. The OrangeCat text carried into Loki does not carry OrangeCat's
  `updated_at` yet.
- **"Older than PRD 5.x of <date>" on a single line.** The packet says the
  rule once; it does not compare each line with the PRD's date.
- **Update with AI** ("ask AI to propose a rewrite") is R5.7. Update here is
  the owner typing.
- The live Loki profile's own stale fields (`repo` says `g-but/cockpit`) are
  data on the server. They are for the owner to click through once this is
  released; this build did not touch production data.
