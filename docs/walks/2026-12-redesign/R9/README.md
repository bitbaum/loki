# R9 — Projects

State: **started**. The Sessions tab is built; the rest of the item is not.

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

Tests and pictures: `project-sessions` (rules), `project-sessions-browser`
(`sessions-390-dark.png`, `sessions-1280-dark.png`,
`sessions-none-390-dark.png`).

## Different from the sheet, with the reason

- The sheet (`pages-project-sessions-*`) says "Grok · Your computer" and
  "Loki's computers". The PRD calls that sample stale: the tab names the
  machine by its hostname and says Loki Cloud.
- No panel beside the list: a row opens the Terminal, where the session is.

## Not built

- The tab set of the PRD (Overview · PRD · Sessions · Site · Feedback · Share
  · Settings). Today's Story, Plan, Activity and People tabs are still there;
  Site and Share are not tabs yet.
- A session's name from its task: the tab shows the title a session was
  given. One started without a title has none, and says so.
- The new-project chooser and its three doors, Missions folded in, the phone
  card with one session, the list's "last session" line.
