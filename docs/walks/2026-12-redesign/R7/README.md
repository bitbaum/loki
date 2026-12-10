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

- The top bar's search field and the "N need you" pill in the top bar.
- The bell panel and the help panel to their sheets.
- No picture of the search with the new rows: the stage has not drawn the
  palette yet.
