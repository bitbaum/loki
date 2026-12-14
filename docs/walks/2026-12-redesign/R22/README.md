# R22 — baseline and budgets

## The page-size ratchet (built 14 Dec)

Decided 14 Dec: **a page may get smaller or stay as it is; it may not grow past
its measured size.** The proposed 200 kB stays written down and is not enforced
(every page already misses it); the measured sizes are the bar.

- **What it measures** (`scripts/ci/js-budget.ts`): for every page of a build,
  the gzipped kB of the JavaScript it loads, read from the build output (each
  page's client manifest lists its files; its layouts and the app shell are
  added). It needs no browser and no running app, so it runs on every build.
  It is a proxy for "JavaScript sent", not the number a browser reports: the
  landing page reads 290 kB here against 224 to 303 kB measured live on 10 Dec.
  What matters is that it is measured the same way every time.
- **The bar:** `docs/budgets/js-per-route.json`, 107 pages. Room above a page's
  baseline: 2 kB or 1%, whichever is larger. New pages are listed and never
  fail; a page that got smaller is told so, and the baseline is lowered with
  `pnpm run check:js-budget -- --update` in a reviewed change.
- **Where it runs:** in GitHub's Deploy build (`deploy.yml`), right after the
  build and before anything is published. A page that grew stops the release.
  Not yet in the pull request check, which does not build.
- **Tested** (`js-budget`, on a small fake build): which files a page counts
  (its own, the layouts above it, the shell; not a sibling's, not the error
  page's), the measuring, the three exit codes, and that loosening the rule
  turns the test red.
- **What it found:** `/inbox` is the heaviest page, about 560 kB, nearly three
  times the proposed 200 kB; the app pages are 430 to 520 kB.

## What is measured (added 10 Dec, late evening)

**The public pages, live**, read-only, with `scripts/prd-baseline.ts`:
`public-2026-12-10.md`. Eight pages on a phone profile. In short:

- **JavaScript sent is over the proposed 200 kB on every page measured**: 224
  to 303 kB. The budget is a proposal; the baseline already misses it, and
  that is reported here, not hidden. G sets the final number.
- Largest contentful paint: 1.5 to 3.0 s, four of eight pages over the
  proposed 2.5 s. The laptop was under load, so this is an upper bound.
- Layout shift: 0 on seven pages, 0.05 on `/docs`.
- Two accessibility findings (axe, WCAG 2.2 A and AA): a list on the landing
  page whose markup is not a valid definition list, and a scrolling region on
  Pricing that the keyboard cannot reach. Both are fixed on this branch
  (see the pull request).
- `/api/health`: p50 97 ms, p95 480 ms from this laptop, network included.

**Still not measured:** the five signed-in screens, JavaScript per signed-in
route, the Terminal's echo and first output, the read endpoints' p95 on the
server itself, connection counts, and INP. Each needs the app running with
data, or a production build; the table below says which.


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
