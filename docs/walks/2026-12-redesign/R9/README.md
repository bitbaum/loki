# R9 — Projects

State: **mostly**. The project page has the PRD's seven tabs, with the
Sessions and Site tabs built, and "New project" has its three doors. Missions
is folded in (14 Dec, below).

## Built

- **Sessions tab** on the project page, third, after Overview and PRD
  (`ProjectSessions`, `src/lib/project-sessions.ts`): every session of the
  project with what it was for, its true state (Asking you, Working, Open,
  Ended, Finished, Failed, Queued), its AI tool, its model when recorded, the
  machine by its own name, and when. What needs the person comes first. A
  session Loki stopped itself says why. A row opens the session in the
  Terminal. It reads the one session index, so this tab, the Terminal and
  Machines agree.
- Nothing is a default: an AI tool that was not recorded reads "AI tool not
  recorded", a session with no title "Session with no name recorded".
- **Fixed on the way:** after `main` was merged, the project page had the PRD
  tab twice (both sides had added it). There is one.

- **The seven tabs, in the PRD's order** (4.1 rule 3): Overview · PRD ·
  Sessions · Site · Feedback · Share · Settings, the same row on the phone.
  What the old tabs held is kept, under its own heading, and old links still
  open it:
  - **Story** (was a tab) is on the Overview (PRD 9C.3), with **Goals** (was
    "Plan") under it. `#context` and `#plan` open the Overview at that place.
  - **What happened** (was "Activity") is under the sessions on the Sessions
    tab. `#activity` opens it.
  - **Share** was "People": who is in the project, and under it **What is
    public** (the share link, the public listing), which sat in Settings.
    `#people` opens it.
- **Site tab** (`ProjectSite`, `src/lib/project-site.ts`,
  `GET /api/v1/projects/:id/site`), the owner's: the live address, one
  sentence on the last walk through the site, the pages it opened (a page
  that could not be opened says why) and what it found, each finding saying
  whether a fix was asked for or it waits for a decision. "Walk through it"
  opens the walk on its own screen. With no walk yet, it says so and lists
  nothing as checked.

- **New project: three doors** (`NewProjectChooser`; sheet `u-new-project-*`):
  From GitHub, A folder on a computer, From scratch, each saying what it
  needs. The first two were reachable only from the empty Home screen. The
  computer is named by its hostname when it reported one; none is made up.
  An account the fleet builds sites for also gets "Build a site for someone".
  Test `new-project-browser` (pictures `new-project-*.png`; no line is cut
  off at 390).

Tests and pictures: `project-story-tab-leads` (the tab set, its order, the
story on the Overview, the old links), `project-site` (rules),
`project-workspace-browser` (the tabs at 320, 390, 768 and 1440; pictures
`site-320.png`, `share-320.png`), `project-sessions` (rules), `project-sessions-browser`
(`sessions-390-dark.png`, `sessions-1280-dark.png`,
`sessions-none-390-dark.png`).

- **The list says who is building** (`src/lib/project-working-session.ts`;
  sheet `projects-phone-r3`): a project that is building reads "Building now
  · Claude Code · g-latitudee7470": the AI tool of its open run, and the
  machine that took the run, by the machine's own name (Loki Cloud for the
  cloud). A run from before the machine was recorded names its AI tool only;
  nothing is filled in. Tests: `project-working-session`,
  `projects-list-browser` (pictures `projects-list-*.png`).

- **The sheet's filters, with their counts** ("All 4 · Working 2 · Needs
  you 1 · Live 1"): Working is what is being built now or about to start;
  Needs you is what the row's own line asks for; Live is a project with a
  live address that the last look did not find down. The address keeps the
  choice (`/projects?filter=working`).

## Different from the sheet, with the reason

- The filters are a menu ("Show: All (4)"), not a row of chips. The list's
  own rule from the owner's phone is "fit or menu": with the two filters it
  already had (a next step, shared with you) six chips do not fit a phone.

- The Site sheet shows a picture of the live page and each page's check time.
  The tab shows no picture (the stored walk keeps one frame, of whatever page
  it ended on, which would pass for the home page) and no time per page (the
  walk records one time, said once in the sentence).
- The Share sheet has "Only you / People you invite" as a choice. The tab
  keeps today's controls (invite a person; the share link; the public
  listing), which do the same things.
- The story on the Overview is the whole editor, below the build status, not
  only mission and vision: those fields are what briefs every AI tool, and an
  earlier guard records the owner looking for where to write them.

- The sheet (`pages-project-sessions-*`) says "Grok · Your computer" and
  "Loki's computers". The PRD calls that sample stale: the tab names the
  machine by its hostname and says Loki Cloud.
- No panel beside the list: a row opens the Terminal, where the session is.
- The list's row keeps the words it had ("Building now", "Needs you: 2
  notes"), not the sheet's "Working". On a 390 px phone a long machine name
  is cut with "…" at the end of the line; the whole name is on the project's
  Sessions tab.

## Missions folded in (14 Dec)

Missions' two views that Projects lacked are filters on the Projects list now:
**Needs a plan** (no objective, or no goals) and **Reported done** (every goal
reported done), each with its count, chosen by the same rule Missions used
(`projectPlanState`, checked against Missions' own filter in
`projects-plan-filters`). `/missions` and `/missions/:id` redirect to
`/projects` and `/projects/:id`; the pages, their list component and the
sidebar entry are gone, and Prompts moved into the "Talk" group so no group
holds one page. Seen in the running app: the Show menu read "Needs a plan (3)"
and "Reported done (1)" on the seeded data, and choosing one set
`?filter=needs-plan` and narrowed the list (`projects-lenses-1280-dark.png`).
A project's page has "Make it happen" and, with a problem reported, "Needs
fixing"; "Recent work" shows once it has runs.

## Not built

- A session's name from its task: the tab shows the title a session was
  given. One started without a title has none, and says so.
- The session's task on the row.
- The three doors as a page of cards (the sheet): they are rows in the sheet
  that "New project" opens, which is one tap fewer.
