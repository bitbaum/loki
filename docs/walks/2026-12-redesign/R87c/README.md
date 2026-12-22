# R87c — end records, real titles, and one folder form

created_date: 2026-12-22
last_modified_date: 2026-12-22
last_modified_summary: Earlier shows a short title from the real task, one folder form, and a recorded close. Empty Workspaces stay hidden on the Inbox.

Live check of #1895 at 12:31 Zurich: times, reasons, folders and Resume
were there, and the terminal did not take focus on load. Three things failed.

## Root cause of the missing end record

A session Loki closed on purpose went through `terminatePty`, which marked
the tab closed and wrote no end. The exit watch then skipped the record
because the close was on purpose. The Causius session was still active at
12:12, after the 12:05 runner restart, so the restart itself is not what
left it without a reason. The later close wrote nothing, so Earlier said
"Ended, reason not recorded" and no bell or Inbox item was raised.

Every close now writes an end with its time and a plain-words reason. A
restart writes `runner-restart` for sessions that were open. Each end that
is not live again raises one bell and Inbox item.

## What the pictures show

The terminal sidebar with a recorded memory stop, and three live-shaped
titles: Substrata, Bitbaum, and Causius. Each row has a short title, the
folder as `…/dev/<project>`, and Resume.

- `earlier-390.png` — phone width
- `earlier-1920.png` — desktop width

## How it was checked

`npx tsx scripts/test/session-list-display.ts`,
`npx tsx scripts/test/session-end.ts`, and
`WALK_DIR=docs/walks/2026-12-redesign/R87c npx tsx scripts/test/session-never-vanishes-browser.ts`.
