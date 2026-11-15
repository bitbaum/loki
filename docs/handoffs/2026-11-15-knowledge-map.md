# Memory map checkpoint

The owner rejected this first interface after deployment. Continue from the
[connected-workspace correction](2026-11-15-knowledge-map-redesign.md); this file
preserves the original implementation and verification history.

The owner approved building the map in Loki and clarified that WhatsApp was
not the request. It must work for humans and agents, be beautiful and playful,
and remain usable as it grows. Investor-facing views need a deliberate public
projection; private memory never becomes public by being connected.

## Implementation in progress

Branch `feat/knowledge-map`. The first slice lives on the existing authenticated
Memory page, behind its existing private-zone gate. It reads owned projects,
remembered entities, recorded relationships, goals and observed package uses.
No inferred business relationship is promoted to fact. No database migration
or runner change is planned.

The graph contract and deterministic layout are independent of database and
React. Loki owns adapters and authorization. Follow package-plan.json; extract
the experience before a second app needs it rather than copying it.

Focused project handoffs should include purpose, next recorded work, goals,
connections and verification reports, with provenance. Never include project
resources, credentials or unrelated personal memory. Agent-reported tests are
not independently verified evidence. Markdown and JSON exports remain private;
a user deliberately exporting is not public publishing.

## Context and subsequent work

Fleet's `docs/ecosystem-second-brain.md` and continuity checkpoint carry the
cross-project placement decision and research context. The outcome benchmark
checkpoint is separate. Honest capped outcomes, runner-captured verification
and repeated-gap stopping remain separate orchestration work, not shipped by
this map change.

## Resume

Read this checkpoint, AGENTS.md, REVIEW.md and package-plan.json. Inspect the
working tree and test output before assuming completion. Record verification,
PR and deployed evidence here as they become available.

## Implemented and checked locally

The real Memory page now renders the portable projection. Search uses SearchKit
and ChatKit dictation; the constellation is bounded to eight neighbors with a
fuller relationship list, traversal history and an Explore action. Project
handoffs copy or download Markdown. An explicit disclosure precedes a private
JSON export. Repository and website links reject embedded credentials and drop
query strings. The project source supplies grounded connection facts through
both seed retrieval and its existing read tool, without adding a second tool
or bypassing MCP authorization.

The real-component preview rendered in both themes at phone and desktop widths
with no overflow or console errors. The interaction script passed at 320, 390
and 1280 pixels: package dependents, back navigation, typo-tolerant search,
empty-search recovery, export disclosure and 44-pixel map touch targets. The
initial visual review caught short action targets; these were corrected.
Pure projection tests passed for tenant isolation, project/entity deduplication,
credential-field omission, narrow handoffs, recorded-evidence qualifications and
retrieval planning. The existing retrieval planner's 41 checks also passed.

Full `pnpm run verify` is running as this checkpoint is written. Do not infer
its result from the focused checks. Local logs are scratch evidence, not remote
backup: `/workspace/work/map-verify.log`, `map-interactions.log` and
`map-types-final.log`. The normal push hook and CI remain required. No merge,
production deployment or authenticated production exercise is claimed yet.

Remaining acceptance: finish full gates, publish the branch/non-draft PR through
normal hooks, inspect CI/review, follow the fleet sweep and deployment, then
exercise the authenticated Memory page and record live evidence. This sandbox
has no configured production session or SSH key; use the established supported
smoke path if available, without logging credentials or publishing private map
screenshots in public workflow output. Investor/public publishing, calendars,
commitments and a distributed graph service remain subsequent slices.

## Local gate completed

The full `pnpm run verify` rerun exited 0: 639/639 unit test files, the home
suites, desktop checks and the remaining canonical gates passed. The initial
run found an ordering assumption in usage-summary; the new registry entry now
preserves existing order and its eight checks pass. The fleet-wide sibling
checkout inspection was explicitly not run by its gate in this single-app
checkout; register integrity ran.

Final browser checks also exercised actual Markdown/JSON download contents,
keyboard traversal with focus retained on the selected node, and a synthetic
500-node workspace at 320/1280px. The visible graph stays at eight neighbors,
the directory at 30 results and the relationship list at 100 rows. No node
collisions or row text clipping remained. Both themes and empty/busy variants
rendered without overflow or console errors. Rows in constrained flex lists
must not shrink; the preview now checks that failure class. The Memory page
uses AutoRefresh without the global pull gesture, so nested list scrolling is
not interpreted as a request to reload the page.

Final focused lint, type and design checks passed. The normal push hook will
check the committed snapshot again. Publication and live evidence remain the
next steps; this paragraph does not assert a deployment.

## Published implementation and final ordering correction

Implementation commit `36c9bc60` is saved on remote `feat/knowledge-map`; its
normal push gates passed, including all 639 unit files and 130 home tests.
Final review then found that equal-date development reports selected the first
entry rather than the last appended report. The projection now breaks date
ties using append order, with a regression asserting that the old next step
cannot enter the handoff. Focused projection tests pass; this correction is
being committed and pushed through the same normal gates before opening the
non-draft PR. No history rewrite or force push is needed.

## Deployment prerequisite (current)

Map PR #1735 merged as `85192684b9b9993df9a5d2ee162eba1062e55542`.
Its PR CI and merged-main CI passed. Reinstalled the merged dependency floor
and reran the real-component browser/render checks successfully, including
phone visual inspection. Production still serves the earlier revision.

Deploy run `43733398548` built the app and bridge successfully, then both its
first attempt and one bounded retry failed at the receipt metadata API lookup:
GitHub's installation API quota was exhausted. This was before shipping to the
box. Active prerequisite branch: `fix/receipt-visibility-from-event`.

The existing receipt-visibility resolver now prefers the workflow event's
matching repository name and typed private boolean, falling back to the API
when the event cannot establish scope. The dedicated deploy reuses this same
resolver. No hostname-based inference or permissive unknown default is added.
Regression cases cover API failure, public/private events, mismatched repo,
string booleans and malformed payloads; receipt staging tests also passed.
Next: publish this prerequisite through normal hooks and a non-draft PR, follow
its CI/sweep, then verify the served commit and private access boundary.

This sandbox's Node fetch needs `NODE_USE_ENV_PROXY=1`; otherwise direct fetch
is refused while curl works. Use that environment flag for ship:report.
No Loki session/private PIN is configured, so authenticated production rendering
and a private-data screenshot remain unverified. Never substitute fixture
screenshots for that journey or publish private screenshots in public logs.
