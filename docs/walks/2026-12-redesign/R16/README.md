# R16 — Business area

State: **started**. Loki's metrics export is built. The area itself (`/admin`
with its six sections), the financial model and the presentations are not.

## Built

- **`GET /api/admin/metrics?from&to`** in the shape every product exports
  (`bitbaum.admin-metrics/v1`, Finance's admin build spec), so the owner's
  unified admin can read Loki like every other product
  (`src/lib/admin-metrics/`, `src/app/api/admin/metrics/route.ts`).
  - **What it reads today:** accounts active in the last 1, 7 and 30 days (a
    prompt to a project or a message to Loki), sign-ups in the period and the
    share of them that pay now, paying accounts per plan (a settled pass in
    force; a plan granted by hand is not revenue), the monthly price of those
    plans summed, and calls per AI vendor in the last 30 days.
  - **Null is missing, never zero.** Fees, refunds, churn, the cost of AI in
    francs, failures per vendor and the budget are not recorded by Loki, so
    they are null. A read that fails leaves its figures null too.
  - **The door:** the `ADMIN_METRICS_TOKEN` as a bearer, compared in constant
    time. Without it, with a wrong one, or while it is not set, the answer is
    404, the same as an address that does not exist (9.2's acceptance).
- Finance's own checks, ported with the export: `validateExport` (the schema
  checks) and `appRow` (paying is the sum per plan; the failure rate only
  when failures were counted).

Tests: `admin-metrics-export` (the shape, null not zero, the door),
`admin-metrics-db` (the reads against a scratch database: activity, sign-ups,
a settled pass counted and a hand-granted plan not, calls per vendor).

## Found while building it (on `main`, not from this build)

Two queries handed a `Date` raw to SQL, which the database driver cannot
write, so each threw on every call:

- **Confirming a waitlist entry** (`confirmWaitlist`): every "confirm your
  email" link failed. Sign-ups are paused, so the waitlist is the only door.
- **The owner's revenue summary** (`getRevenueSummary`): the Revenue card on
  `/system` catches the error and shows nothing, so it never appeared.

Both are fixed in their own commit, with a test that runs them
(`sql-dates-db`) and a guard on the pattern (`no-raw-date-in-sql`).

## Not built, and why

- **The financial model** (Finance's `gen.py` and `check.py` in TypeScript,
  with its inputs in `src/config/business/model.ts`). Its inputs are the
  company's costs, salaries and raise figures. This repository is public
  today, so they are not copied in until G says so (see the main list).
- `/admin` with Overview, Business model, Plans and revenue, Financial
  model, Presentations and Sign-ups; the two decks; personal links.
- R16.1 (Business as one reusable module) and R16.2 (owner price changes).
