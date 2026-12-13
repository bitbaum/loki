# R5.3 — Controls at the PRD level

State: **partly**: watch, a note, pause and go on, and stop, for one build
session.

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
  - **Pause** and **Go on** (`src/lib/prd-build/owner-pause.ts`,
    `POST /api/control/prd-build`). A pause is **recorded on the build
    first** and the session is told second: it finishes the step it is on,
    commits, and waits. The record is what makes it a pause: the watchdog
    resumes a build that has gone quiet, and a build that stopped because
    its owner asked would look exactly like one that stalled. A paused build
    is left alone until its owner says go on. If the record cannot be
    written, nothing is sent. The page shows a paused build as Held, "You
    paused it. It waits for your word to go on.", and the button reads "Go
    on". Each is written to the control record with who and when.
- A control is a command to Loki, not to a machine: each goes through the
  route that steers a session, which queues the words for the runner on the
  machine that holds the work. So they are the same on a phone and a
  computer, for a session on Loki Cloud and on a computer.
- A session that has ended shows no controls; a viewer who may not start
  work is shown none.

Tests and pictures: `prd-controls` (the words), `prd-owner-pause` (the mark,
that the watchdog leaves a paused build alone and watches it again after "go
on", the page's state, the order of record and words, and that only a
person's own builds can be paused), `prd-truth-browser` (the
controls on the page: the note that was sent, asking it to stop, each control
a finger's size, none for an ended session; `prd-controls-*.png`).

## Not built

- Pause and go on for the **whole PRD** at once: today it is per build
  session, and there is one session at a time.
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
