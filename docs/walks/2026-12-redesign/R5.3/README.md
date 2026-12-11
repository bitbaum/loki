# R5.3 — Controls at the PRD level

State: **started**: three of the PRD's controls, for one build session.

## Built

- On the PRD page, each build session's card has, for someone who may start
  work on the project (`PrdSessionControls`, `src/lib/prd/controls.ts`):
  - **Watch**: opens that session in the Terminal.
  - **Send a note**: the words go to the session as "A note from the owner
    about this build. Read it before your next step and follow it", so it is
    read as a direction ("do this item next", "skip that one").
  - **Ask it to stop**: it finishes the step it is on, commits, writes where
    it stopped, and stops. Its terminal is not closed from here, because that
    would lose what is not committed.
- A control is a command to Loki, not to a machine: each goes through the
  route that steers a session, which queues the words for the runner on the
  machine that holds the work. So they are the same on a phone and a
  computer, for a session on Loki Cloud and on a computer.
- A session that has ended shows no controls; a viewer who may not start
  work is shown none.

Tests and pictures: `prd-controls` (the words), `prd-truth-browser` (the
controls on the page: the note that was sent, asking it to stop, each control
a finger's size, none for an ended session; `prd-controls-*.png`).

## Not built

- **Pause** and **resume** for the whole PRD, at the end of the current step.
- **Redirect** as controls of their own (skip an item, do this item next):
  today they are said in a note.
- **Approve** (the one yes, and what is parked for G), and **Move** to the
  other machine.
- "Waiting for g-latitudee7470 to wake · Move to Loki Cloud" when the machine
  that holds the work is asleep.
- The notifications at each phase end, on "needs G" and on a held release.
- Each control recorded in Activity as its own line, and the test that runs
  each control against a session on Loki Cloud and one on a computer: both
  need live sessions.
