# R0.6 — capacity self-help

Built: every gate of PRD 3.2 as a rule over a reading, with "not reported" as
its own answer (`src/lib/prd-build/capacity.ts`), the thresholds in one file
(`src/config/machine-thresholds.ts`), a reader for this machine
(`scripts/prd-capacity-check.ts`), and the order of 0A.3 as a decision: clean
regenerable files when disk is the problem, move to the other allowed machine,
wait; the owner is told once, after six hours of every allowed machine
failing. Tests: `scripts/test/prd-capacity.ts`, passing, using the PRD's own
10 Dec readings (swap 72% fails, 93% disk passes a heavy step and fails the
fallback verify, 6.7 GB free fails on the laptop).

**Not built: the part that acts.** Nothing cleans, moves or waits on this
decision yet. Cleaning is 7.4 (the runner removes files and re-checks each
one); moving uses `src/lib/reroute-queue.ts`, which today only moves queued
work from a shut laptop to the cloud. Neither was changed.
