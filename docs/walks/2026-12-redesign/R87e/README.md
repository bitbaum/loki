# R87e — Earlier titles, folders, Resume alignment, and timezone

created_date: 2026-12-22
last_modified_date: 2026-12-22
last_modified_summary: Untitled rows get a dated name, titles end on a complete phrase without branch ids, missing folders use the project path, Resume sits in one column, and today/yesterday follow the viewer clock.

Live check of 8297c1ca at 13:20 Zurich: the hover panel, newest-first
order and dates passed. Seven polish items remained.

## What changed

- A row with no task is named from the run, prompt, PRD item or a
  readable branch. If none of those exist, the row says
  "Untitled session, 19 Dec". A bare project name is never the title.
- The summariser ends on a complete phrase, so "Make Loki the place
  where any" becomes "Make Loki the place".
- Branch ids and hashes are stripped from the short title.
- A missing folder uses the project's own folder before "folder unknown".
- Resume sits in one aligned column, including when a title wraps.
- Today and yesterday use the viewer's timezone, Zurich on the first
  paint. A midnight test keeps a 23:30 Zurich end as yesterday after
  00:30, even though both instants share a UTC day.
- At 1920 the left list defaults to 480 px and stays resizable, so
  titles fit on one line even when the Home terminal is open.

## What the pictures show

The fixtures use the live-shaped titles from the 13:20 check: an
untitled Loki row, "Make Loki the place…", and the Substrata draft PR
with a branch id.

- `earlier-390.png` — phone width, the session list
- `earlier-1920.png` — desktop width, Home terminal open, left list

## How it was checked

`npx tsx scripts/test/session-list-display.ts`,
`npx tsx scripts/test/session-end.ts`,
`npx tsx scripts/test/session-index.ts`, and
`WALK_DIR=docs/walks/2026-12-redesign/R87e npx tsx scripts/test/session-never-vanishes-browser.ts`.
