# R13 — Activity

State: **mostly built**. No pictures: the Activity page reads the database
on the server, and this build has not run the app (see the note at the end).

## Built

- **Every line names the AI tool and the machine**
  (`eventWhere`, `src/lib/activity-events.ts`): "Claude · g-latitudee7470",
  "Claude · Loki Cloud". The machine is recorded on the run when its runner
  acknowledges the prompt (`payload.ranOn`, no migration; `stampRunMachine`),
  with the machine's own hostname. A run from before that says "machine not
  recorded": the sheet's own rule ("not recorded yet. Loki records the AI
  tool and machine of every run from this redesign on").
- **Repeats collapse** (`collapseRepeats`): failures of one project with the
  same cause, next to each other, are one line with "×3". Things that worked
  are never folded.
- **What Loki did by itself**, as lines of their own
  (`src/lib/activity-system-lines.ts`): each watchdog action (a resume
  planned, a resume, a pause; PRD 0A.2 "every watchdog action is an Activity
  line") and each session a machine stopped because its box froze or held too
  much memory, with the machine's name and that the work is kept.
- The new kinds `machine_move` and `machine_cleanup` are defined. Nothing
  records them yet, because moving work and cleanup are not built (R12), so
  none is listed.

Tests: `activity-lines` (the machine on a line, "not recorded", repeats, the
lines for what Loki did), and the existing `activity-events`,
`activity-words`, `activity-grouping`.

## Different from the sheet, with the reason

- The sheet has filters for AI tool and machine and a panel beside the list.
  The page keeps its existing scope (time, project, what to show); the AI
  tool and machine are on each line. The filters and the panel are not built.

## Not built

- Filters by AI tool and by machine; the panel that explains one event.
- (Done 11 Dec: `/decisions`, `/history` and `/digests` go to Activity from
  the one redirect table; they were three page files holding one redirect
  each. A query on `/digests` is carried over.)
- Pictures at 390 and 1280: they need the signed-in app with data.
