# Loki redesign remainder — 22 Dec 2026

created_date: 2026-12-22
last_modified_date: 2026-12-22
last_modified_summary: One pull request for the remaining Next items after R87e, with the hold label.

This walk records the remainder build: R85/R108, R93, R92/R119/R118, R94/R110,
R91, R86, R89/R107, terminal truthfulness, session safety, the capacity view,
R77's cheap limits, R105/R106/R109/R100, and R132.

## What changed

- Model lists come from each CLI. A missing login is unknown until the tool
  says it is signed out. Compute providers include the account's own machines.
- Dispatch routes model from the job and the live inventory. Grok is never
  chosen automatically. PRD builds open into `main`.
- Compute says when nothing is running, lists CI jobs when GitHub answers,
  and shows the configured memory and CPU ceilings.
- Earlier rows show the folder before the time, titles open the session, and
  a known project folder is used when the stored path was empty.
- A stop snapshots uncommitted files first. A worktree can be cut from a
  chosen base branch. Swap alone does not hold a launch while RAM is free.

## How it was checked

`npx tsx scripts/test/r85-remainder.ts`,
`npx tsx scripts/test/autopilot-routing.ts`,
`npx tsx scripts/test/awareness-picture.ts`,
`npx tsx scripts/test/session-list-display.ts`,
`npx tsx scripts/test/session-index.ts`,
`npx tsx scripts/test/prd-load.ts`,
`npx tsc --noEmit`, `pnpm run lint`, `pnpm run check:design`.
