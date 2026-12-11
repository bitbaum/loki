# R2 — navigation config, redirects, phone navigation equal to desktop

## Built

- **One config** (`src/config/navigation.ts`, with the redirect table in
  `src/config/redirects.ts`): the sidebar's places, the phone's bottom bar, the
  More sheet and the avatar menu as one menu with one order, and every old
  address with where it goes.
- **Sidebar:** Loki, Inbox, Projects, Terminal, Machines, Activity.
- **Phone bottom bar:** Inbox · Projects · Terminal · Loki · More. The More
  sheet leads with Machines and Activity and ends with Settings, Look, Help and
  report a problem, and Sign out last and apart.
- **Inbox** is at `/inbox` and holds what Home held. `/control`, `/home`,
  `/agents` and `/duet` redirect there; the three page files that only
  redirected are deleted. In-app links, notifications and labels say Inbox.
- **Project tabs on the phone:** the same tabs as on a computer in one row
  that scrolls sideways, the current tab marked and kept in view. PRD is the
  second tab.
- Signing in with X lands on `/loki`.
- Phone search next to the bell was already there (`AppTopBar`).

## Tests (all passing here)

`navigation-parity` (new: at most two taps on the phone to every place desktop
reaches, one menu order, members see no Business or Private area, a redirect
only to a page that exists and never beside a leftover page file),
`navigation`, `nav-surfaces`, `project-workspace-browser` (320, 390, 768,
1440), `mobile-flow-browser`, `session-sheet-browser`,
`terminal-tabs-browser`, `palette-entries`, and the tests whose expectations
named Home or `/control`.

One honest cost: the search palette's typo benchmark has one new miss
("onbox", a slip of Inbox, lands on the onboarding prompt template first and
Inbox second). It stays above the test's floor, which was not lowered.

## Not built, and why

- **Old addresses that still have their page.** `/today`, `/approvals`,
  `/suggestions`, `/my-feedback` (wait for the Inbox to absorb them, R8),
  `/missions` (R9), `/decisions`, `/history`, `/digests` (R13), `/screen`,
  `/control/workspace` (R10), `/system` (R12). Each is in the table with the
  item it waits for; redirecting one before its new place does what the old
  page did would take a working page away. The sidebar still shows those pages
  in folded groups under the six places.
- **Business** in the More sheet and avatar menu: in the order, not drawn,
  until `/admin` exists (R16). A row that opens nothing is not shown.
- **Private area** as one row in the avatar menu: the sidebar's Private group
  and its lock are unchanged.
- **Avatar menu order** on desktop: the menu component is `@bitbaum/accountkit`
  and was not reordered here.
- **Sidebar footer with one line per machine**: needs the status module (R1).
- **Public header, footer and phone menu** from this config: R17.
- **Pictures.** No walk pictures of the shell: it needs a signed-in app, and
  this lane has no database. The browser tests above render the real
  components at phone and desktop widths.
