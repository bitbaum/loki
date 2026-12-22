# R87d — Earlier titles, full-task panel, folders, times, and width

created_date: 2026-12-22
last_modified_date: 2026-12-22
last_modified_summary: Earlier shows a 3-to-6-word title, the full task on hover, focus or tap, a folder on every row, today or yesterday times, and a wide list at 1920.

Live check of c4cfcb95 at 12:59 Zurich: the bell and Inbox alert worked.
The Earlier list still showed prompts cut at a fixed length, a native
title tooltip, missing folders, bare HH:MM, and a narrow column at 1920.

## What changed

- A stored prompt, including one already cut short, becomes a 3-to-6-word
  title at read time. The dispatch prompt is used when it is fuller than
  the stored line. No model call.
- Hover, keyboard focus and tap open a panel with the full task text.
- Every row has a folder line. A missing folder is taken from the same
  tab or project, or the row says "folder unknown".
- Times read "today HH:MM", "yesterday HH:MM", or a short date. The list
  is newest first.
- At 1920, with nothing open, Earlier also sits in the main pane so titles
  fit on one line. At 390 the session list stays the phone surface.

## What the pictures show

- `earlier-390.png` — phone width, the session list
- `earlier-1920.png` — desktop width, the sidebar and the main-pane list

## How it was checked

`npx tsx scripts/test/session-list-display.ts`,
`npx tsx scripts/test/session-end.ts`,
`npx tsx scripts/test/session-index.ts`, and
`WALK_DIR=docs/walks/2026-12-redesign/R87d npx tsx scripts/test/session-never-vanishes-browser.ts`.
