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

- **Filters by AI tool and by machine** (`whereOptions`, `filterByWhere`,
  `ActivityWhereMenus`): two menus on their own line under "What happened",
  each offering what the window's lines name, with how many. "Machine not
  recorded" is offered as what it is, last. One AI tool, one machine, or
  both; the count beside "Show" follows; the address keeps the choice
  (`/activity?tool=…&machine=…`). A menu appears only where there is a
  choice.
- **Nothing cut on a phone**: a line takes a second row when it needs one,
  because the AI tool and the machine are at its end and one row cut exactly
  them off.
- **The day is the reader's day.** A bug on `main`, found on the first
  picture of this list: days were cut by the UTC date, so what happened at
  00:22 in Zurich stood under "Yesterday" with "00:22" beside it. Fixed
  (`groupEventsByDay` takes the zone the page writes its times in).

Tests added: `activity-where`, `activity-stream-browser`. Pictures here:
`activity-*.png` (the list), `activity-one-machine-*.png` (narrowed to Loki
Cloud).

## Different from the sheet, with the reason

- The sheet has a panel beside the list that explains one event. A line
  opens the run on its project's page instead; the panel is not built.
- The filters apply to "What happened". The sentence at the top and "Needs
  you" stay of the whole window, and say so by sitting above the menus.

## Not built

- The panel that explains one event.
- (Done 11 Dec: `/decisions`, `/history` and `/digests` go to Activity from
  the one redirect table; they were three page files holding one redirect
  each. A query on `/digests` is carried over.)
- Pictures of the whole page signed in, with real data: they need the
  running app (R18).
