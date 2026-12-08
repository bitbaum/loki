# DLE-13: Loki visual redesign

Owner, 6 Dec 2026, on a phone in a session: "have we not finished redesigning
Loki? What the hell?" The 390px capture showed a five-row provider card with
five Sign in buttons stacked above the session header, and a "Paused" edge tab
over the transcript. This pass removes stacked chrome; it adds no feature.

## Rules (every screen)

- One header line, one primary button, nothing above the header but the app bar.
- Nothing overlaps the transcript or the composer at 390, 768 or 1440.
- Status is a chip (dot + one word), detail is one tap behind it in a sheet.
- Type scale: page title `text-bar-title`; row title `text-base`/`sm` medium;
  meta `text-micro` secondary. One accent (`accent-*`), used for the active
  segment and the primary button only.

## Session page (`/terminal`), phone first

Regions, top to bottom:

1. **Header** (one row): back · project (button: session list) with one
   sub-line "task · state · model" · provider chip · feedback icon · ⋮.
2. **View toggle**: Chat | Terminal (| Browser, only when a browser is open),
   a compact 32px segmented pill under the header row.
3. **Action banner** (only when needed): one slim line, one button, shown only
   when the provider the current session runs on is signed out or about to
   expire. Otherwise absent.
4. **Session**: full remaining height (chat transcript, or the real terminal).
5. **Composer**: the one SessionComposer.

States of the provider chip: `Ready` (green dot), `Sign in` (amber: a provider
used for development needs a sign-in), `Expiring` (amber). Its sheet lists
only Claude, Codex and Gemini; Grok and Cursor are not development agents and
are not listed; no "needs approval" wording.

Feedback: the widget's edge tab is replaced by a 32px spiral icon in the
header (`data-fc-place="host"`), so nothing floats over the transcript.

Chat: a tool step reads as one human line ("Ran tests", "Edited Header.tsx",
"Checked git"); the raw command is in the expanded detail. Copy / Listen /
Share under an answer show on hover, on focus, or after a long press.

## Home and other pages

Home: Needs you → Being built (human step) → Done; one primary button per
card; start failures never under Done; no raw shell lines. Chat, Projects,
Approvals, Feedback, Today: same shell, one header line, same card style, one
primary button each. See "As built" for what this pass reached.

## Touched files (DLE-12 overlap rule)

Layout, header, chip and CSS only. No terminal attach, PTY, socket, PIN or
auth file is edited. New: `terminal/ProviderStatus.tsx`,
`lib/agents/provider-chip.ts`, `lib/tool-line.ts`, `hooks/use-long-press-reveal.ts`.
Edited: `TerminalMobileHeader.tsx`, `TerminalPageClient.tsx`,
`TerminalSurface.tsx` (header props only), `ClaudeChatView.tsx` (tool line,
actions), `globals.css`. Removed: `ProviderSignInPanel.tsx`.

## As built (6 Dec 2026)

- **Session page:** as designed above. The header's sub-line is "state ·
  task" (the model is already the chip in the composer row, so it is not
  repeated). The chip's states are Ready / Sign in / Expiring; a spare
  provider that is signed out (Codex) does not turn it amber.
- **Home:** a task that stopped with an error moved from Done to Needs you
  (`ControlStopped`, one button: "Ask it to finish"). Identical start
  failures were already one row with a count in the base.
- **Shell:** the folded rail shows a label under every icon; the top bar
  lost the Sessions-drawer icon (and the drawer, a second way to the
  Terminal page): search · live state · feedback · bell · avatar.
- **Chat:** the phone header carries the feedback spiral, not the edge tab;
  answer actions appear on a long press on touch screens.
- **Approvals:** one filled button per screen (Unlock, or the queue's first
  approval); card actions are outlined, Decline is quiet, and a long request
  folds behind "Show all". The project is a link, not a second button.
- **Lists:** a row's "…" appears on hover with a mouse (always on touch).
- **Reviewed, already on target:** Projects, Feedback (one lede, one "Do
  all"), Today.
- **Screenshots** (`after-_*.jpg`, same names as the before set): real
  components with fixture data inside the real shell; no dev login or
  database in the lane sandbox. Today shows only its client cards (its
  server cards query the database). The terminal-view shot's wide letter
  spacing is the sandbox lacking a monospace font, not the page. The
  composer's model chip read "x" only because of fixture data; real ids
  read "Opus 5.5" and Claude Code's "<synthetic>" is already filtered.

Also touched: `shell/AppShell.tsx`, `shell/AppTopBar.tsx`,
`shell/sidebar/SidebarNavItem.tsx`, `shell/FeedbackWidgetContext.tsx` (new),
`loki/ThreadHeader.tsx`, `loki/MessageTurn.tsx`, `loki/RevealTurn.tsx` (new),
`control/ControlNow.tsx`, `control/ControlPanel.tsx`,
`build-requests/QueuedBuilds.tsx`, `build-requests/BuildRequestQueue.tsx`. Removed: `shell/SessionsDrawer.tsx`.

## Overlap with DLE-12 and hotfix/shell-gates

Checked 6 Dec 2026 against `origin/main` 1aa00f8e (the squash of #1785) with
`git merge-tree` and `git diff`.

**Catching up with main.** Merged with base d83437a7, the merge is clean:
`git merge-tree --write-tree --merge-base=d83437a7 HEAD origin/main`. A plain
`git merge origin/main` conflicts. Git takes the older base afbc67c2 because
main holds #1785 as a squash. That shows add/add in
`desktop/src/main/home-terminal.ts` and `scripts/test/home-terminal.ts`, and
also content conflicts in `AppShell.tsx`, `TerminalPageClient.tsx` and
`TerminalSurface.tsx`, plus modify/delete on `ProviderSignInPanel.tsx`. None
are real:

- main differs from d83437a7 in six files only: the two `home-terminal.ts`
  files, `terminal-clean-browser.ts`, `token-session.ts` (test and lib) and
  `auth.config.ts`. None of them is a DLE-13 file.
- In the four DLE-13 files, take this branch's side, and keep
  `ProviderSignInPanel.tsx` deleted.
- In the add/add files, take main's side.
- To check the resolution, `git diff --cached <tree>` should print nothing,
  where `<tree>` is the id that the merge-tree command above prints.
- Merge, never rebase.

**Shared Terminal files (this branch):**

- `TerminalSurface.tsx`: +3 lines. They are the `ProviderBanner` import (L47),
  `extra={toolbarExtra}` on the phone header (L535), and the `ProviderBanner`
  render (L814).
- `TerminalPageClient.tsx`: 4 lines, which pass `<ProviderChip />` as
  `toolbarExtra`.
- `TerminalMobileHeader.tsx`: header rewrite, about 91 lines.
- `ProviderSignInPanel.tsx`: deleted.

The other files this branch edits are listed under "Touched files" and "As
built" above. They include `globals.css`, `AppShell.tsx`,
`ClaudeChatView.tsx` and `ControlPanel.tsx`. No attach, PTY, socket, PIN or
auth file is among them.

**hotfix/shell-gates** (lane loki~624f4133, cc6a1247): it edits 49 files, but
`TerminalSurface.tsx` is the only one shared with this branch.

- Its hunks there are the `runnerTransport` hooks (L358–362) and the
  `ShellBanner` props (L830).
- Merged with this branch they do not conflict
  (`git fetch origin hotfix/shell-gates`, then
  `git merge-tree --merge-base=d83437a7 HEAD FETCH_HEAD`).
- In the merged file, the `ProviderBanner` (L814) sits 20 lines above the
  `ShellBanner` (L834). That is close, so whichever lands second merges and
  reruns tsc.

**DLE-12** (founder terminal, lane fc/b2ccd7de, a local branch, not on
origin): its five commits after 1aa00f8e touch no file this branch touches,
the three Terminal files included. Its brief will reach the Terminal page's
attach and bridge code, so DLE-13 keeps to header, chip and layout. DLE-12
should leave `TerminalMobileHeader.tsx` and `ProviderStatus.tsx` alone and
put any Terminal-page change elsewhere in `TerminalSurface.tsx`.
