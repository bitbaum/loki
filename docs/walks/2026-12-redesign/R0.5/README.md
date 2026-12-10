# R0.5 — watchdog for a handed-over PRD

Built: the decision (`src/lib/prd-build/watchdog.ts`) and its tests
(`scripts/test/prd-watchdog.ts`, passing): what happened to a session
(stopped, crashed, idle, stuck) and what to do (resume on the same AI tool and
machine with 1, 5, 15 minute waits, three times in six hours; then the first
usable choice auto mode offers, never one reported out; another machine when
the runner is gone; one message and a timed retry when nothing can continue;
a mid-run question answered from the PRD or parked).

| PRD test | Covered by |
|---|---|
| kill the agent: it resumes | decision test (`stopped` → `resume`) |
| kill the runner: the work moves | decision test (`crashed` → `switch`, another machine) |
| quiet for 10 minutes: it resumes | decision test (`idle` → `resume`) |
| three failures: the switch follows 7.10, never onto one that is out | decision test |
| all tools out: one message, then a timed retry | decision test |

**Not built: the part that acts.** Nothing calls this yet. The reaper
(`/api/crons/reap-stale-runs`) still closes a quiet run after 30 minutes, for
PRD builds too. Wiring it needs a run to be marked as a PRD build, a place to
keep the resume count, and a real session to kill; none of that can be
checked in a sandbox with no database and no runner, and a wrong change to
the reaper closes or reopens real work. The tests above are of the decision,
not of a killed process.
