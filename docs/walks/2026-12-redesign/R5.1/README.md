# R5.1 — The interactive PRD page and its visual aids

State: **mostly**. The page is interactive and has its four visual aids, each
with its question written on it. "Ask the PRD" is not built.

## Built

- **Tap an arc or a row** to open the item with the evidence that set its
  status (R5).
- **Filters** by status, by phase and by AI tool (the AI tools of the
  sessions on the page; only items a session of that tool is on).
- **"Next"**: the next item nothing links to, and starting a session for it
  (R5.2).
- **Four visual aids, each answering one named question**
  (`src/lib/prd/visuals.ts`, `PrdVisuals`, `PrdRotorelief`):
  - *How far along is this?* The rotorelief: one ring per phase, one arc per
    item.
  - *Which machine runs which session?* Each machine by its own name, with
    the items its open sessions are on, their AI tool and state. A session
    whose machine was not recorded is shown as "Machine not recorded".
  - *What happened today?* The owner's day as a line, newest first: changes
    merged (one line per change, naming every item it carried), each
    session's last progress, each session's own report. Every entry has its
    recorded time.
  - *What is holding an item?* For each item that is not verified, the other
    unverified items its own text in the PRD names. The card says where this
    comes from: it is what the PRD names, not a plan anyone drew.
- **Each opens on the whole screen** (a tap on its corner), and a tap on an
  item there opens that item.
- **Drawn from the page's own data.** Nothing is an example, so nothing is
  labelled one. With nothing to show, each says so in a sentence.
- **The same in words.** Each aid carries a sentence that says what it draws
  ("Loki Cloud: R2 (Claude Code, working). …"), read by a screen reader on
  the card and shown under the drawing when it is open.
- **Nothing moves**, so there is nothing for reduced motion to switch off.

Tests: `prd-visuals` (the three rules), `prd-page-browser` (eight views from
360 to 1920 px, dark and light, one mirrored: every question is on the page,
buttons are at least 44 px, nothing overflows, full screen fills the screen,
the AI tool filter). Pictures here: `visuals-*.png`, `visual-full-*.png`,
`ring-full-*.png`.

## Different from the PRD, with the reason

- "A dependency view between items (what is blocking R12?)": the PRD holds
  no list of which item needs which. What it does hold is each item's text,
  which names other items. The view shows those that are not verified and
  says that this is its source. An item named for another reason ("as in
  R7") is listed too; a real dependency list in the item index would make it
  exact (suggestion 21 on the PRD page).

## Not built

- **"Ask the PRD"** (answers from the file, the evidence and Activity only,
  with numbers put in by code). It needs an AI call with its own limits and
  tests.
- Following progress live within one sync of a merge: the page reads its
  evidence when it is opened and on its own refresh, not on a push.
