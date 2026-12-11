# R16 — Business area

State: **started**. Loki's metrics export and the first Business page
(`/admin`) are built. The business model write-up, the financial model and
the presentations are not.

## Built

- **Business, at `/admin`, the owner's only.** Anyone else, an invited or a
  client account included, gets the same answer as an address that does not
  exist; the page refuses before it reads anything. It is in the owner's
  avatar menu and the phone's More sheet ("Business · owner only"), and
  Settings › Admin has a row to it. It reads, with one exception that was
  already on `/system`: a plan can be granted by hand under Plans and revenue.
  - **Now**: up to five cards, each a fact, why it matters, one next step at
    most and a status (Decide, Watch, On track). A card is made only from a
    fact that was read: sign-ups paused with the waitlist's own numbers,
    whether any account pays, how many accounts were active.
  - **Key figures**: active in 30 days, sign-ups in 30 days, paying accounts,
    monthly revenue. Each shows where it comes from. They are the same
    numbers as the export below, so the two cannot disagree. What Loki does
    not record reads "Not recorded" or "Not live yet", never zero.
  - **Plans and revenue**: the revenue, plans and private-builders cards that
    were on `/system` (which keeps them too, for now).
  - **Sign-ups**: whether they are open or paused (set on the server, not
    changed from the page), and the waitlist: how many, confirmed, invited.
  - **Switches only you turn on**: each guarded switch from the flag registry
    with whether it is on, and what it changes (R1.1). No value is shown.
  - **Not built yet**: the three sections that are not, with the reason.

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

Tests and pictures: `business-overview` (figures with sources, cards from
facts only, a real zero is a zero), `business-overview-browser` (the top of
the page at 390 and 1280, dark and light, `business-*.png`; and that the page
refuses a non-owner before it reads anything), `navigation-parity` and
`shell-menus-browser` (Business in the owner's menus only),
`admin-metrics-export` (the shape, null not zero, the door),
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
- The business model write-up; the two decks and personal links; the
  sign-ups switch from the page (it is the server's setting today); the
  added views of Part II (passes, usage sold and used, the cost ledger per
  account, capacity, the break-even tracker).
- The whole page was not drawn with real data: it reads the database on the
  server, and this build has not run the app. The top of it is staged with
  fixture facts through the real rules.
- R16.1 (Business as one reusable module) and R16.2 (owner price changes).
