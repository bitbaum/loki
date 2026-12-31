# R139.1: each computer says what can be done with it from another device

created_date: 2026-12-31
last_modified_date: 2026-12-31
last_modified_summary: First pictures of the rows, drawn with stand-in computers. No computer runs this yet.

The first part of R139 (two computers on one desk work as one, each part with
its own switch). Pull request #2047.

## What the pictures show

The section "From your other devices" on a computer's page, drawn by
`scripts/test/machine-reach-browser.ts` in the app's own stylesheet. The test
keeps a picture of every view when `WALK_DIR` is set.

- `ready-390.png`, `ready-1920.png`: every part is ready, and the screen and
  the keyboard and mouse each say that the person at that computer is asked
  first.
- `missing-390.png`, `missing-390-light.png`, `missing-1920.png`: the screen
  cannot be shown. The row says why and what to do, with the line to run as a
  command that can be copied. Keyboard and mouse wait for the screen.
- `waiting-390.png`: the computer reports and nothing sent to it arrives. No
  row says ready.
- `unsaid-390.png`: a Loki Desktop that does not say yet whether keyboard and
  mouse work. The row says "Not reported" and nothing is guessed.

## What changed on the page

- The rows are new. Before, being on was the only state.
- The reason a screen cannot be shown stood as one long sentence beside the
  page's buttons, with the line to run inside it. It is now in the row for
  the screen, once, and the line is a command of its own.
- The sentence about keyboard and mouse beside the buttons is now a row too.

## What is missing

- These are stand-in computers. Computers send the new parts with the next
  release of Loki Desktop, so no row has been seen with a real report.
- No picture of the whole page, and none of the deployed page.
- The pair of two computers, and the switches for a shared clipboard and one
  keyboard and mouse, are later parts of R139.
