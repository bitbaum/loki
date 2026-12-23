# R12 — Machines

created_date: 2026-12-10
last_modified_date: 2026-12-21
last_modified_summary: Check AI tools now asks the machine to re-probe every tool, including sign-in, and shows Checking… or that the machine did not answer.

State: **partly**. The list is built to its sheet (`n-machines-sessions-*`);
the opened machine, cleanup, moving work, More power and robots are not.

## Built

- **The list** (`MachinesView`, `MachineRow`): the first line says what is
  being built now, from the sessions on the machines shown; one quiet line
  for the most useful next step when a machine needs care; then Computers and
  Servers, each machine a row with its name and kind, whether it is online,
  disk and memory as measured with a meter, its AI tools in one line, and
  each session with its AI tool and state. A session opens in the Terminal.
  The detail (what needs care, every AI tool with its switch, its terminal)
  opens in place.
- A reading a machine did not send says "Not reported" with a dashed line; it
  is never drawn as zero or as an empty disk.
- On a phone the meters are words under the name ("Online · 6.7 GB free of
  233 GB").
- **A machine opened** (PRD 7.2), in place under its row: what needs care,
  and every AI tool with its state, **what pays for it** (a subscription or
  a key of your own, read from how it is signed in on that machine) and **when it
  last really answered** (the time of the last real call the machine made;
  a failed call says "Did not answer"). A tool the machine never checked
  says "not checked yet". Under the list: what "paid by" means, a link to
  Models and prices, and **Check AI tools now**, which asks the machine to
  re-probe every AI tool (sign-in and a real call), then shows the new report
  and its time. While it waits the button says "Checking…"; if the machine
  does not answer, the page says so.
- **Cleanup: the safety rules, written and tested first** (PRD 7.4;
  `src/lib/machines/cleanup-plan.ts`). They say what may be removed (a
  finished worktree idle for a day, caches, old build output, a lane image
  no lane uses) and what never is: backups, dumps, archives and data;
  uncommitted work or a tip on no remote branch; a primary checkout; anything
  a session uses; anything too young; a path that resolves outside the
  allowed folders; on a person's own computer, anything outside Loki's own
  folders. A fact that is not known keeps the thing. A plan lists what would
  go, what stays and why, and the space it frees; a yes is for one plan, for
  15 minutes, once; and the last check before removing one item judges it as
  it is at that moment, whatever was asked. **Nothing removes anything yet:**
  the runner's part and the screen are not built.
- **Add a machine**: a computer you own (Loki Desktop) and a server you rent
  (the Hetzner key that already exists).
- Names: the computer's hostname and "Loki Cloud".

Tests and pictures: `cleanup-plan` (the four cases the PRD names, unpushed
work, a running lane, a link that leads outside and a backup path, are each
kept; a stale plan and a double confirm are refused), `machine-tool-facts`
(rules),
`scripts/test/machines-status-browser.ts`,
`machines-390-dark.png`, `machines-1280-dark.png`, `machine-open-*.png`
(fixture data; the laptop's readings are the PRD's own of 10 Dec).

## Different from the sheet, with the reason

- The server is named **Loki Cloud**, with "Server · Falkenstein, Germany"
  under it. The sheet names it "Falkenstein" and puts "Loki Cloud" in the
  kind line; the wording rule (2.2) and the sidebar's foot say Loki Cloud.
- "Online", not the status model's earlier "On": the sheet's word.
- **The GPU line has no price.** The list ends with the quiet line "GPUs ·
  none yet", the one group that is named while empty (section 4). The sheet
  also shows one price, "picked by code from the saved provider list" with
  its source and read time. That list (`sources/prices-2026-12-10.json`) is
  not in the package this build reads, and a price is not something to type
  in by hand, so no price is shown.
- No robots group: robots are still in the private area (R12 moves them).

## Not built

- The opened machine's health history and its scheduled jobs. Plan names
  and renewal dates ("Loki plan", "out of quota until Mon") are not read by
  anything yet, so they are not shown.
- Suggestions kept in a table (`machine_suggestions`), the runner's part of
  cleanup and its screen (7.4; a real removal needs a run on a real machine
  with these tests, and a record in Activity of the space freed), moving work
  between machines, More power, compute metering, the
  non-owner view (`k-member-machines-*`).

## Repaired after the first look at the running app (11 Dec)

- On a phone the page's title read "Machi…": the header held a full "Add a
  machine" button. It is the shared header action now (a round "+" in the
  top bar on a phone, a pill with its words from 768 px).
- The empty computer row's sentence was cut with "…"; it wraps.

Both were invisible in the staged pictures, where the page is drawn without
the app's top bar (`../R18-preview/README.md`).
