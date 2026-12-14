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

## The left arrow key (reported 10 Dec; a cause found in the code and fixed)

The terminal sends keys one request at a time, and whatever was typed while a
request was in flight went out together as the next one. Under any delay,
three presses of the left arrow reached the session as one write of nine
bytes, and "y" then Enter as one write of two. An AI tool's screen reads
several keys in one write as pasted text (this repository recorded that on
19 Oct for commands, and the runner's own typing code learned it for
prompts): the arrows did nothing or left "[D[D" in the field, and the Enter
became a new line instead of sending.

Now each key is its own write (`splitKeystrokes` in
`src/lib/session-keystrokes.ts`): every arrow, function key, Alt and a
letter, Enter, Tab, Backspace and Ctrl and a letter alone; a run of ordinary
characters together; a paste whole. Test: `split-keystrokes` (nothing is
lost or reordered, whatever is typed).

**Not confirmed in a live session.** The cause fits the report and the fix
is tested as a rule; whether it is the whole of what was seen needs someone
to hold the left arrow in a session on a slow connection.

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
  on a phone and garbled display after a resize. The code that keeps the
  session's width equal to the grid's (`src/lib/terminal-size-sync.ts`) was
  read and no fault was found by reading; it needs the live case.

## Added in PRD 5.14: the terminal as good as a local one (13 Dec)

G, 11 Dec 10:39 and 10:41 (PRD 6.5.1). What is built so far:

- **R10.1, the connection.** `desktop/src/main/bridge-subscriber.ts` ended
  the connection for good after one 401 or 403. On 11 Dec that left the
  laptop reporting while every key and resize from the browser was dropped,
  until a restart. Now a refusal is retried like any other failure, more
  slowly (15 s doubling to 5 min; a dropped connection 1 s doubling to
  30 s), and the status says why. The wait is a pure rule
  (`nextBridgeRetryMs`); test `bridge-retry`, which also checks that only
  `stop()` ends the connection.
- **Shown.** A machine whose readings arrive while its connection is down
  reads "Reporting, not connected" (it read "On, not taking new work"), with
  an amber dot on its card, "not connected" in the menu line, and a finding:
  "… reports but is not connected: what is typed or sent to it from Loki
  does not arrive. It reconnects by itself; if this stays, restart Loki on
  that machine." Tests: `status-model`, `machines-status-browser`.
  In the Terminal, where it matters most, the line for a machine in this
  state now says the same: "… is on, but its connection to Loki dropped:
  what you type here does not reach it. It reconnects by itself; if this
  stays, restart Loki on that machine." (`terminal-machine-words`).
- **R10.2, nothing rewritten.** The browser's terminal had
  `convertEol: true` for a machine's stream. Every frame of that stream is
  the PTY's own bytes (the live deltas, the replay when a window opens, the
  server's remembered screen), and there a bare line feed means "down one
  row, same column". It converts nothing now.
- **R10.2, a second window does not reset the first.** For every window
  that opened, the machine stopped and restarted its stream and re-sent the
  history as a "snapshot", which every open window took as a reset: opening
  the session on a phone wiped the screen and scrollback on the computer.
  The machine now keeps a running stream and sends the screen in a frame
  marked `join`; a window that is already live does not take it
  (`takesFrame`). Test: `terminal-frames`.
- **Why one session still has one size.** A session's AI tool draws for one
  width and height. Loki's window and a local terminal attached to the same
  background session are two clients of it, and the tool redraws for
  whichever resized last. That is why resizing one garbles the other. An
  own size per window needs each window to be its own client with its own
  drawing; it is not built.

- **R10.2, keys.** Three things a local terminal gets right and Loki did
  not:
  - A paste of more than 4,000 characters typed straight into the terminal
    went out as one write, was refused whole by the route, and nothing
    arrived. Writes are now cut into pieces that fit, never inside a
    character (`keystrokeWrites`).
  - Ctrl-Shift-V wrote the clipboard to the session as if typed. It goes
    through the terminal's own paste now, which tells the tool "this is a
    paste" where the tool asked to be told, so three pasted lines are text
    and not three commands.
  - When the grid is wider than its box, a scrollbar took its height out of
    a box the rows were already fitted to, and the last row was cut off.
    The box has no scrollbar of its own now and still scrolls sideways.
  Tests: `split-keystrokes`, `terminal-frames`.
  Known and not fixed: Shift, Ctrl or Alt with F3 is dropped. Its code is
  the same bytes as a terminal's answer to "where is the cursor", which
  three places remove so that answers are not typed into the session.
  Telling them apart needs the key to be taken before the terminal turns it
  into bytes, and the two later filters to know it.
- **R10.3, the session list.** The chip in the terminal's bar ("2 open ·
  1 to resume · 2 outside Loki") opens one list in three groups: open now,
  ended and can be resumed, and on your machines started outside Loki. Each
  row: what it is for, its state, AI tool, machine, and the last two parts
  of its folder (the project and the worktree). A session Loki cannot open
  has no button and the list says so. Pictures: `sessions-*.png`. Test:
  `terminal-switcher-browser`. The staged test caught a defect of this
  build before it left: the list had imported the server's list of AI
  tools, which reads files and cannot load in a browser; the name now
  comes with the row from the server.

Not seen working on a real machine: the retry against a bridge that answers
401 and then 200, and a full-screen tool drawn through the new path. Both
need a Loki Desktop build on a machine, which is a release.
