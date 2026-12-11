# R12.1 — machine telemetry and care

Built: the suggestions as a tested function (`src/lib/machines/suggestions.ts`,
`scripts/test/machine-suggestions.ts`, passing), reading the one thresholds
file (`src/config/machine-thresholds.ts`). Fixed order: fix or clean, use what
is idle, what only the owner decides, add capacity last and only when the
first three would still leave the machine short. The PRD's acceptance sentence
is a test ("Disk 93% full, 11 GB free · read 12:40 · automatic cleanup found
nothing to remove at 11:44 · see what is taking space"); a failed unit is a
suggestion; a reading that was not taken produces nothing.

**Not built:**
- Disk, swap and load in the machine heartbeat. The runner and Loki Desktop
  do not send them, so no real machine can produce a suggestion yet.
- Platform's `host-check`, `ops-pressure` and `disk-gc` results recorded as
  machine facts.
- The `machine_suggestions` table (a migration), the Machines card, the
  morning brief's Machines line and the Inbox item.
- Cleanup itself (7.4).
