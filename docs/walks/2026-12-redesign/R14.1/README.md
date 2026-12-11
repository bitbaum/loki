# R14.1 — Live status in every AI chat

State: **Loki's side built; no pictures yet**. The shared chat package already
draws the line, its clock and the steps it opens to. What was missing was
that the line always names the real current step in plain words.

## Built

- **Plain words for every step** (`src/lib/loki/step-words.ts`): each of the
  24 tools Loki's chat can call has a short phrase about the thing worked on
  ("Looking through your projects", "Reading a web page", "Checking what waits
  for your yes"). A running tool used to read "Running list projects": its
  raw name with the underscores removed.
- **The most specific true thing, in this order** (`liveStepWords`): a stage
  the server named; the tool running now; "Writing the answer" once its words
  arrive; "Reading what it found" on a further pass; "Reading your message"
  before anything is known; and "Working on it" only when nothing more
  specific is known.
- **The steps so far** (the list the line opens to, kept under "Thought for …"
  after the answer) now name each tool as it starts, in order, and say
  "Reading what it found" where they said "Round 2".
- **Every Loki chat**: Ask Loki, the terminal's Loki rail and the prompt
  library's Run sheet read the same hook, so all three changed together.

Test: `live-step-words` (every tool in the registry has a phrase; a phrase is
a verb phrase with no raw name, id or path, and is never the generic line; the
order above).

## Not built, or not checked

- **In the shared package** (`@bitbaum/chatkit`): marking the current step in
  the opened list, and a short detail per step (what was read, what was
  changed). This build did not change the package; a change there is released
  from its own repository so every app gets it.
- The session views where an AI tool works in a terminal: their status comes
  from the session, not from this hook.
- Pictures on phone and desktop, dark and light: they need a running chat.
