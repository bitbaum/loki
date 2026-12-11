# R9.1 — Mission, vision and changelog on the project Overview

State: **mostly built**.

## Built

- **The story on the Overview** (with R9): the fields that brief every AI
  tool (mission, vision, customers, problem, solution and the rest), under
  the heading "Story", editable in place. `#context` opens it.
- **Goals** under it (was the "Plan" tab). `#plan` opens it.
- **Changelog** (`ProjectChangelog`, `src/lib/project-changelog.ts`): what was
  built, when, and by which AI tool where that is recorded, newest first.
  Nobody types it. It is put together from
  - the repository's commits (the change's own words, without its label or
    ticket number; the AI tool only when the commit carries a co-author line
    for one),
  - Loki's runs that ended in success and said what they did (the run names
    its AI tool; the line opens the run),
  - the reports sessions left, when they have a date that can be read.
  A failed run, a run that said nothing and an undated report are not in it.
  The same work reported twice is one line. It shows the newest eight and
  says how many are older.

Tests and picture: `project-changelog` (rules), `project-workspace-browser`
(the changelog on the page at four widths; `../R9/changelog-320.png`).

## Not built

- A project made from OrangeCat arriving with mission and vision "proposed"
  and a confirm control (9B.7): the fields arrive, the mark and the control
  are R21's.
- The changelog on the share page (off by default, D43) and its per-project
  switch.
- Each done item on the PRD page linking to its changelog entry.
