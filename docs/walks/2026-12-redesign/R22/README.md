# R22 — baseline and budgets

**Not measured.** This is the record of why, and of the little that could be
read.

The PRD asks for page vitals of the five main screens on a phone profile, JS
per route, terminal echo and first-output times, API p95 of the read
endpoints, connection counts and an accessibility scan, before any screen
changes. Every one of those needs the app running with data:

| Measure | Why it was not taken |
|---|---|
| Page vitals, five main screens | They are signed-in pages. The build lane has no database (no `DATABASE_URL`, no Postgres, no container runtime), so the app cannot serve them. |
| JS per route | Needs a production build. Disk on Loki Cloud was 94% full (9.5 GB free) at 15:12 UTC; the fallback-verify gate (under 90%) fails, and a build was not started against a failing gate. |
| Terminal echo and first output | Needs a runner and a live session. |
| API p95 of read endpoints | Needs the running app and data. |
| Connection counts | Needs the running app. |
| Accessibility scan | Needs rendered pages; none of the main screens can be rendered whole here. |

No budget is proposed or changed in this folder, because a budget set without
a baseline is an invented number.

What exists that a later run can use: `scripts/test/lib/render-fixture.ts`
renders real components with the real stylesheet in a headless browser, at any
width, in dark and light. It is enough for a per-component accessibility scan
and layout checks, not for vitals.

**This item is open.** Screens were changed after it (R2 navigation, R5 PRD
tab), which the PRD's order did not intend: the baseline for those is the
`main` commit `67eb32ef`, still measurable from a machine that can run it.
