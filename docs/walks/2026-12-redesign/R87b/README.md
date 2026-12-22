# R87b — Earlier titles, end reasons, and terminal focus

created_date: 2026-12-22
last_modified_date: 2026-12-22
last_modified_summary: Earlier lists a human title, when the session ended and why, and a Resume button. A legacy row says the reason was not recorded.

Follow-up to R87. The live check on `/terminal` found Earlier rows that said
only "Ended · Resume", titles cut from the raw brief, and keyboard focus in
the live terminal on page open.

## What the pictures show

The terminal sidebar with no live session. Earlier lists:

- a recorded memory stop, with the time, the measured hold and the cap, and Resume
- a legacy Causius row whose brief named a file: the short title has no path,
  the line says "Ended, reason not recorded" and the last-activity time
- a second Causius row with the same title, told apart by folder and time

- `earlier-390.png` — phone width
- `earlier-1920.png` — desktop width

## How it was checked

`npx tsx scripts/test/session-list-display.ts` and
`WALK_DIR=docs/walks/2026-12-redesign/R87b npx tsx scripts/test/session-never-vanishes-browser.ts`.
