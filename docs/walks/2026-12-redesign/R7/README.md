# R7 — Shell

State: **partly**.

## Built

- **Sidebar foot**: one line per machine, by its own name, from the one
  status model (`SidebarMachines`; test `machines-status-browser`).
- **The phone's More sheet and the avatar menu** in the decided order: the
  account, Machines with what needs care, the Private area row for an owner,
  Settings, Look, Help, Sign out last (test `shell-menus-browser`; pictures
  `more-*.png`).
- **The Inbox's count in the navigation**: beside Inbox in the sidebar and on
  the phone bar's Inbox tab, one number read once for both (`useInboxCount`).
  Nothing is shown at zero or when the count could not be read (picture
  `bar-inbox-count-390-dark.png`).
- **The top bar** (from a tablet's width up): the search field says what it
  finds ("Search projects, sessions, machines"), and the Inbox's count is
  there as the sheets draw it ("12 need you"), a link to the Inbox, read
  from the same one number (picture `top-count-1280-dark.png`).
- **Search finds sessions, machines and Inbox lines** besides projects and
  pages (`palette-entries`; test `palette-entries`). A session row says its
  state, its AI tool when the session reported one, and its machine by name;
  an Inbox row opens where the decision is made. The rows come from the same
  status and Inbox reads their own screens use, asked only while search is
  open.

## Different from the sheet, with the reason

- The sheet groups results under headings (Projects, Sessions, Machines,
  Inbox). The list stays one ranked list, best match first, and each row
  says its kind on its second line: a typed word then finds the best match
  across kinds on Enter, which headings in a fixed order would not give.
- "Ask Loki instead: Tab" is not a key here. The existing last row "Ask Loki
  to do: …" stays, chosen with the arrow keys, because a search that started
  work on one key press was work nobody meant (audit of 12 Nov).

## Not built

- The bell panel and the help panel to their sheets. The bell still counts
  notifications; the count of decisions is the pill beside it.
- The live-state pills that are still in the top bar (the runner's and
  "working now"): the PRD's bar holds search, the count and the avatar only.
- No picture of the search with the new rows: the stage has not drawn the
  palette yet.

## The bell (11 Dec; sheets `u-bell-*`)

"12 need you. The bell counts everything in the Inbox." Built to that:

- The bell's number is the Inbox's own count (`useInboxCount`, the one read
  the sidebar, the phone's bar and the top bar share). It counted notices
  before, so it read 1 beside an Inbox reading 3 (seen in the running app).
  No number while the count is not known; never a zero.
- Its panel opens on the Inbox's first five lines (`src/lib/inbox/bell.ts`):
  who and what, then the kind and how long ago; red only for what is wrong
  now (a failed run, a machine past a limit). Each line opens where its
  decision is made. Then one button, "Open Inbox", saying how many more.
- What happened (a deploy finished, a notice) is still in the panel, under
  its own heading with "Earlier" below, and is not counted.

Tests: `inbox-bell` (the words, the lines, the order, and that the badge
reads the one count), `alert-list-browser` (the panel in a browser;
`bell-390-dark.png`).

Different from the sheet: the sheet's panel holds only the Inbox's lines.
The notices stay below them here, because nothing else lists them yet;
they go to Activity when it does.

## Help and report a problem (11 Dec; sheets `u-help-*`)

The account menu's "Help and report a problem" opens a panel
(`HelpPanel`): a search over the guides, the guides (the sheet's three
first: Quickstart, Install Loki Desktop, Feedback widget, with its words),
and "Report a problem".

- **One list of guides** for the Documentation page and the panel
  (`src/config/docs-guides.ts`), so the two cannot name different pages.
- **The search** is over the five guides' titles and words. When nothing
  matches it says so and points to the Documentation page; it does not look
  inside the pages.
- **Report a problem** opens the feedback sheet, with or without the spiral
  in the top bar (before, the row opened it only when the spiral was
  hidden). Where that sheet is not there it opens the help page.

Different from the sheet: the sheet draws a text field for the report inside
the panel. A report is written in one place in Loki, the feedback sheet,
which attaches the page and the time by itself; a second field here would
be a second thing to keep right. The button opens the first.

Tests: `help-panel` (the list, the search, one source, the wiring),
`help-panel-browser` (`help-*.png`), `phone-chrome`.

