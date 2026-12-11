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

- **The financial model** (11 Dec; PRD 9.2 point 4), in three parts:
  - *The model itself* (`src/lib/business/model.ts`): Finance's rules, the
    part every product shares, written again in TypeScript. The cost ledger
    per month in CHF, what each plan costs to serve at most (the payment
    fee, AI at its cap, a share of the server), what a sale leaves, how many
    sales break even, a what-if for customers per plan with runway when cash
    is given, the two tables as CSV, and Finance's checks ("no sale loses
    money", AI at most its share of the price, the sale-cost ceiling,
    "unknown is never zero").
  - *Parity with Finance's own scripts* (`business-model-parity`): where
    `gen.py` and `inputs.yaml` are on the machine, both are run on the same
    inputs and compared. Run here on 11 Dec against the real inputs: all 10
    cost lines, all 12 plans, the burn and break-even match. Nothing of
    Finance's is copied into the repository to make it run; without the
    files it skips.
  - *On Business* ("Financial model"): the checks, the plans table, the
    ledger with a status and a source on every line, the downloads (owner
    only, 404 for anyone else), the what-if. On a phone each row is a block
    with every figure on its own line, so none is behind a sideways scroll.
    Pictures: `model-*.png` (a sample product with sample numbers).
- **Where the numbers are: provisional, owner to confirm (decision 7).** The
  PRD puts Finance's inputs in `src/config/business/model.ts`. They are the
  company's costs and fees, and the repository is readable outside the
  company, so they are not in it. Business reads Finance's inputs as JSON
  from a file on the server (`LOKI_BUSINESS_INPUTS_FILE`); without it the
  section says "The model's inputs are not on this server" and shows no
  figure. To change this later is one function (`loadBusinessModel`).
  To make the file from Finance's `inputs.yaml`:
  `python3 -c "import yaml,json,sys; print(json.dumps(yaml.safe_load(open(sys.argv[1])), default=str))" inputs.yaml > inputs.json`
  Salaries, the legal form and the raise are in Finance's model and were
  not ported: they are the company's, not a product's.
- **One source for prices and included AI (R16.2).** The model does not
  read Loki's plans from Finance's file. It reads the price and the AI a
  pass includes from the files Pricing reads (`lokiPlans`: `config/plans`,
  `lib/plan`), costed with OpenRouter's fee on credits at Finance's
  exchange rate. A price changed there changes here; a test holds the two
  equal. With Finance's real inputs this shows two checks failing (included
  AI over Finance's 30% rule on Pro and Team): `../R16.2/README.md`.
- **Reusable (R16.1), for this part:** `src/lib/business/` imports nothing
  from Loki and names no product (a test reads the folder for both); the
  page section and the what-if (`src/components/business/`) are given a
  model and know no product. Tested with a sample product that is not Loki.

Tests: `business-model`, `business-model-parity`, `business-model-load`,
`business-model-browser`.

- **Presentations** (11 Dec; PRD 9.2 point 5), the part that needs nobody:
  - *A deck is data* (`src/lib/business/deck.ts`, reusable): slides of a few
    words; a slide names a figure by key and the product supplies it when the
    deck is shown. A figure with no reading reads "Not recorded" with the
    reason; it is never left out and never zero.
  - *The two decks the PRD names* (`src/config/presentations.ts`): "Loki:
    overview for investors" (9 slides) and "Loki for studios" (5), both
    drafts for the owner to finish. **Their words are the site's own**: every
    sentence is read from the copy the public pages already show (the
    mission, the investors page, the three steps, where the work runs, the
    pricing promise), so a deck cannot say what the site does not. **Their
    numbers are never typed**: a test fails on a digit in a slide's words.
    Prices come from Pricing, accounts and revenue from the same export the
    owner's admin reads, costs and break-even from the financial model.
  - *The viewer* (`src/components/business/Deck.tsx`, to the sheets
    `n-share-deck-*`): one slide at a time, whose view it is, "n of N", Next,
    Back, the arrow keys, dots, "Contact the founder", every figure with its
    source (a link where there is one), the mark's rings and the floor on
    the opening slide. Nothing moves by itself. Pictures: `deck-*.png`.
  - *On Business*: the decks listed with "Preview"; the preview page
    (`/admin/presentations/<slug>`) is the owner's only, checked before
    anything is read, and not indexed.
  - *Sharing*: the PRD says personal links, who opened what and revoking
    live in the project's room on OrangeCat, and that Loki builds no second
    tracking. Loki cannot call the room from here, so Business links out to
    Loki's page on OrangeCat and says so. **A deck cannot yet be opened from
    a personal link**: that needs the room to hand the link to Loki (an
    OrangeCat change, outside this build).

Tests: `presentations`, `deck-browser`.

- **Business model** (11 Dec; PRD 8.2, 9.2 point 2): the write-up, in the
  PRD's five sections with a table of contents (What we charge for, How we
  charge, What it costs us, Is it sustainable, Who buys). **It is composed,
  not typed** (`src/lib/admin/business-writeup.ts`): the words are the ones
  Pricing shows, the plans and prices are Pricing's, whether paying is on is
  read from its switch, and the costs, the checks and break-even come from
  the financial model. The PRD's own text for this section carried typed
  figures that were out of date within weeks (`../R16.2/README.md`), which
  is why. The section's shape is reusable (`src/lib/business/writeup.ts`,
  `src/components/business/Writeup.tsx`). Tests: `business-writeup`,
  `business-writeup-browser` (`writeup-*.png`).
  Different from the PRD: there is no Edit button. Each sentence is edited
  where it lives (the pricing copy), and it changes here with it; a second
  place to edit the same words is what let them drift.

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

- Opening a deck from a personal link; the revenue sides beyond the plans
  (Cloud hours, GPU hours, the marketplace: nothing sells them yet); the
  sign-ups switch from the page (it is the server's setting today); the
  added views of Part II (passes, usage sold and used, the cost ledger per
  account, capacity, the break-even tracker).
- The whole page was not drawn with real data: it reads the database on the
  server, and this build has not run the app. The top of it is staged with
  fixture facts through the real rules.
- R16.1 for the rest of Business (the Overview, Plans and Sign-ups sections
  still read Loki directly) and R16.2 (owner price changes).
