# R12 — Machines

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
- **Add a machine**: a computer you own (Loki Desktop) and a server you rent
  (the Hetzner key that already exists).
- Names: the computer's hostname and "Loki Cloud".

Test and pictures: `scripts/test/machines-status-browser.ts`,
`machines-390-dark.png`, `machines-1280-dark.png`, `machine-open-*.png`
(fixture data; the laptop's readings are the PRD's own of 10 Dec).

## Different from the sheet, with the reason

- The server is named **Loki Cloud**, with "Server · Falkenstein, Germany"
  under it. The sheet names it "Falkenstein" and puts "Loki Cloud" in the
  kind line; the wording rule (2.2) and the sidebar's foot say Loki Cloud.
- "Online", not the status model's earlier "On": the sheet's word.
- **No GPU row.** The sheet shows one price, "picked by code from the saved
  provider list" with its source and read time. That list
  (`sources/prices-2026-12-10.json`) is not in the package this build reads,
  and a price is not something to type in by hand. The row comes with the
  price source.
- No robots group: robots are still in the private area (R12 moves them).

## Not built

- The opened machine as its own view (health history, scheduled jobs, "Check
  AI tools now", what pays for each tool).
- Suggestions kept in a table (`machine_suggestions`), cleanup from the UI
  (7.4), moving work between machines, More power, compute metering, the
  non-owner view (`k-member-machines-*`).
