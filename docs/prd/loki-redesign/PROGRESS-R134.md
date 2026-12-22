# Progress: every page rebuilt (R134), then the rest of the open PRD

created_date: 2026-12-22
last_modified_date: 2026-12-22
last_modified_summary: Started; the page shots that prove each page.

Branch `prd-remainder`, one pull request into `main` with the `hold` label.

How a page is proven here:

1. The page is photographed at 390 and 1920 px by
   `scripts/shots/page-shots.ts`, run in CI by the existing Chrome ledger
   workflow (the `ledger` label): the real app, built and started, with the
   showcase account.
2. It is compared with its 10 Dec sheet for structure, content and states. The
   look is the current shell, not the sheet (R134, design source).
3. After the deploy it is photographed again on the live site. Only then is it
   **done** (R135).

The sheets are private while this repository is public, so the pictures that
show them stay in `/home/ubuntu/loki-proof/R134/` on the Loki Cloud server.
This file and the pull request hold the page's own pictures and the result of
the comparison in words.

Status words: **open** · **built** (in this branch, not photographed) ·
**compared** (photographed and matched to its sheet) · **done** (live proof).

## Pages

The first run of the job sets the starting point; the table is filled from it.
