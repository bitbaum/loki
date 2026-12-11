# R12.2 — AI tool and model state and usage

State: **started**. The one shape and the one sentence are built and tested,
and what already exists is shown in two more places. A subscription's
remaining share is still read by nothing.

## Built

- **One reading, one sentence** (`src/lib/ai-usage/reading.ts`): tool, model,
  what pays (the four `paid_by` values), the window, what is left, the reset,
  the source and the read time. `usageWords` says it the PRD's way: "Claude ·
  your Claude plan · 64% of the week left · resets Mon 09:00 · read 12:40".
- **One rule, not two.** Whether a reading is out, known or unknown is
  decided by the auto-mode router's own `readQuota` (R12.3), and the
  six-hour limit is the router's number: what a person is shown as unknown
  and what auto mode treats as unknown cannot differ.
- **Unknown, never full** (`usageState`): a reading that is missing, older
  than 6 hours, from a window that has started again since, or that cannot
  be understood (a share outside 0 to 1, an amount with no limit) reads
  "unknown". No path says full or 100%.
- **What it is for:** `mayStartOn` refuses a new session only on a fresh
  reading that says nothing is left (unknown never refuses, or a silent
  reader would stop all work); `usageWarning` at 80% and 100% used.
- A row of `provider_quota` (the rate-limit headers of calls Loki makes
  anyway) becomes a reading (`readingFromQuotaRow`).
- **Shown from what exists today:** the opened machine says what pays for
  each AI tool and when it last really answered (R12); the morning brief's
  Machines line says when an AI tool is out, with the run's own words.

Test: `ai-usage-reading` (the PRD's example sentence; missing, stale and
unparseable are unknown; out; warnings; the quota row), `morning-brief`.

## Not built, and why

- **Reading a subscription's remaining share.** The PRD lists the sources as
  "to verify" (Claude Code's status output and its `rate_limits` fields; the
  other tools' own status). They have to be checked on a machine with a
  signed-in session, read-only, before a reader is written. Until then a
  subscription tool is "out" only from a run that hit its limit, and
  "unknown" otherwise.
- **The one table** for readings per account, machine, tool, model and
  window: it is a migration in the batch G approves (D11).
- The same line in Settings › AI tools and models, the Terminal's picker and
  the Ask Loki composer; warnings to the bell; admission using `mayStartOn`.
  Each needs readings to exist first.
- The 6-hourly check that calls the model is unchanged (S0, B14).
