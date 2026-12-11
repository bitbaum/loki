# R10 — Terminal

State: **started**. The statuses the Terminal shows are true; the layout and
the pickers of the `k-terminal-*` sheets are not built.

## Built

- **Three false statuses fixed**, each with a test:
  - a computer that still reports is never called offline, and is named by
    its hostname (`terminal-machine-words`);
  - the header names an AI tool only when the runner reported one
    (`terminal-agent-truth`);
  - "asking for permission" needs a real question on the screen, not a line
    that only contains the words (`permission-prompt`).
- **A session Loki stopped itself says why** (a box that stopped answering or
  held too much memory), and can be resumed (R0.5, R0.6).
- **No Loki Cloud access** (sheet `k-terminal-nocloud-*`): an account that has
  no Loki Cloud was told "You can't see this cloud runner: it works for its
  owner's account". It now reads: "Loki Cloud is not part of your account
  yet. Run this on your own computer: Loki Desktop connects it in two
  minutes, your AI tools sign in there with your own plans, and your files
  stay on it." The button under it leads to Loki Desktop
  (`terminal-whose-runner`).

## Not built

- The header and right panel of `k-terminal-desktop` and `k-terminal-phone`:
  the AI tool picker with who pays, the machine picker, the model from the
  run record, the PRD item a session builds.
- The vendor's sign-in inside the terminal; "Waiting for capacity" with the
  real reading and the line position; "AI usage ran out" with its four
  choices (it needs the pass and usage models, which are not live).
- "Join the Loki Cloud beta list": there is no such list yet, so no button
  offers it.
- Not reproduced without a live session, so not changed: the terminal's size
  on a phone, garbled display after a resize, and the left-arrow key.
