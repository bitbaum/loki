# DLE-11: Terminal and sessions redesign

Design pass, written before the code (5 Dec 2026). Scope: the 15 items of the
DLE-11 brief, the 8 slices of the session-steering brief, QA items 16–21 and
the lane-driving frictions 22–27. "As built" at the end says what the code
does where it differs from the plan.

## Goal 1 (5 Dec, 20:47): the Terminal is the real terminal

This outranks everything below. Where the two differ, this section wins.

**What the owner asked for.** Press Terminal and see the terminal: Claude
Code itself, every key passed through, the same on every device. Left arrow
shows the sessions that are running; Enter opens one; Esc goes back. Bots
start named sessions that appear in that list, and hand back a link.

**What was found.** Claude Code already keeps that list: its session view
(Left arrow) shows the machine's sessions under "Needs input", "Working" and
"Completed". Measured with Claude Code 2.1.337 in a terminal on the box
(5 Dec, 22:20 UTC): **only its background sessions are in that view.** A
session started plainly with `claude --name` is listed by `claude agents
--json` and is not shown there, so the sessions Loki started were never in
the list the owner looks at. A session started with `claude --bg --name` is
there under its name at once, Enter opens it, Esc returns, and `claude attach
<id>` opens it in any terminal. What was also missing is a way to stand in
front of the list: Loki showed one project's screen at a time, wrapped in
its own tabs, box and side panel.

**Design.**

1. **One home terminal per machine.** A reserved tab, `loki-home`, holds one
   Claude Code that is not tied to a project. It runs inside a terminal
   multiplexer session named `loki`, as the builder's own user:
   `zellij attach --create loki` where Zellij is installed, `tmux new-session
   -A -s loki` where only tmux is, and plain `claude` where neither is (then
   it lives as long as the builder does, and cannot be attached from
   outside). The builder says which of the three it got; the page never
   claims an attach command that would not work.
2. **The Terminal page opens on it.** No project named in the link: the home
   terminal, full height, raw. No prompt box, no side panel, no conversation
   view: keys go to the screen as typed (arrows, Esc, Ctrl, Enter). The bar
   above it is one line: which machine, the attach command to copy
   (`ssh <user>@<host> -t zellij attach loki`), who is signed in, and the
   list of sessions. "Your computer" opens the same thing on the laptop, with
   no project to pick first.
3. **Bots start named background sessions.** `/api/inject` starts each piece
   of work as its own session (`session: "fresh"`), named from the request
   (`title`), on the model asked for. The builder starts it as one of Claude
   Code's own background sessions (`claude --bg --name … --model …`) and the
   session's tab attaches to it (`claude attach <id>`): the tab's screen and
   keys are the session's, so the prompt is typed into it as before, and it
   is in the native list under its name from its first second. The `openUrl`
   in the answer opens the Terminal on exactly that tab. Closing the tab
   stops the session (it stays readable under "Completed"). A Claude Code
   without `--bg` gets the plain launch. Project tabs stay for sessions that
   are running (nothing Loki did not start is closed), behind the session
   list rather than as the page's front.
4. **Nothing types into the home terminal but a person.** `inject`,
   `dispatch` and `tab-inject` refuse the home tab, as they refuse a shell:
   a sentence a bot wrote must not land in the owner's own Claude.
5. **Ops work is labelled and apart.** An incident dispatch (a failed unit on
   the box) starts its own session named `ops · <unit> failed`, never in a
   project's shared session. It is still the same Claude account, so it is in
   the native list, under that name; a list of its own needs a second Claude
   sign-in on the box, which is the owner's to make (see "Open, with owner").
6. **Kept:** the session index and its API, model and title at launch, resume
   in place, the hook and lock work, and item 27 (the home terminal is never
   closed or parked by Loki, and does not count against the session limit).
   **Dropped as the front of the page:** the tab strip of projects, the prompt
   box and the conversation view. They remain for a project's own session.

**Who may open it.** The same people who may open an agent session on that
builder (lib/execution-access). It is not behind the shell's PIN: it has the
reach of an agent session on that builder, not more.

**Open, with owner.**

- **Sealed or on the machine: the owner's choice, and it works either way.**
  The builder on bitbaum runs every session in a sandbox
  (`LOKI_EXECUTOR=sandbox`). Until the owner says otherwise the home terminal
  runs there too, **inside the seal**: Claude Code itself, every key passed
  through, the machine's whole session list (the list is kept in the user's
  `~/.claude`, which every sandbox shares; seen from a sandbox on 5 Dec).
  Two things differ from a terminal on the machine, and the page says them
  in one line: there is no `ssh … attach` (the multiplexer and its socket
  would be inside the sandbox), and Enter opens only sessions started in
  that terminal (a background session is reached through a socket of the
  sandbox it runs in; the others are listed with their state and open in
  their own tab, which is what a dispatch's link does). **On the machine**
  (an unsealed builder, a laptop): Zellij session `loki`, the attach command
  on the page, one daemon, so Enter opens every session. To have that on the
  box the owner allows the founder's home terminal to run unsealed there:
  leaving Claude lands in a login shell as `ubuntu` on the box that serves
  the live sites, which is why it is not switched on by a lane and should
  sit behind the shell's PIN. The code change is a second executor for that
  one tab; nothing else in the design moves.
- Zellij is on the box (`/usr/local/bin/zellij`), tmux too. Neither is in the
  sealed image, and neither is needed there.
- Whether `ssh … zellij attach loki` sees the session depends on the builder's
  unit: a multiplexer started inside the builder's sandbox keeps its socket
  there. If the attach finds no session, the builder unit needs
  `ZELLIJ_SOCKET_DIR` on a path both share. Not testable from a lane.
- A truly separate ops list needs its own `CLAUDE_CONFIG_DIR` and sign-in.

**keller-wake.service.** See `docs/design/dle11-keller-wake.md`.

## Rules

- A terminal looks like a terminal. The conversation view is the same session,
  drawn from the agent's own log.
- One primary action per screen. Chrome is one line; the session gets the rest.
- One status model: `src/lib/execution-status.ts`. Every surface asks it; no
  surface matches a failure string of its own.

## Screen map

| Screen | What it shows | Primary action |
| --- | --- | --- |
| Terminal | One toolbar line (where it runs, providers chip, view switch, model chip), the tab strip, then the session filling the viewport, then the one box | Type into the session |
| Tabs | One tab = one session of one project. Label: project + task, with model and live/finished in the tooltip and dot. Incident sessions sit in their own lane tab, never under the project's base tab | Open the tab |
| Session list | Every session on every machine (live, ended but resumable, ended), from the session index | Open, or Resume on an ended row |
| Side panel | Status of the session **in this tab** (never the project's latest run), derived from the status model plus whether the screen is live | Ask Loki |
| Home | What needs the person. No operator notices, no test traffic, no empty bars | The first card's action |
| /approvals | Each item ends in one next action. Finished items stop offering Watch. Queued-for-Loki runs appear under take-over whichever wording they failed with | Approve / Take over |

Removed from the Terminal page: the page title block on desktop, the
three-row provider panel (becomes a chip that expands), the separate source
bar and session bar (merged into the toolbar).

## Session data model

One **session record** per `(machine, provider, provider session id)`; where
the provider session id is not known yet the tab stands in.

```
id            stable: "<machine>:<tab>" for a Loki PTY, "hook:<sessionId>" for a hook row
tab           lane tab ("Heidi~b1d5bd70") or project tab
projectKey    base project of the tab
machine       "cloud" | "local"
folder        cwd / worktree
provider      claude | codex | gemini | …
providerAuth  signed_in | signed_out | expires | not_installed | off
origin        loki_pty | hook_reported
liveness      live_pty | ended_resumable | ended
state         working | idle | waiting | done | failed
waitingReason permission | dialog | question | ci | sign_in | null
title         the person's request, readable (not the injected prompt)
model         what the session was started with, when known
runId, lastActivityAt, openUrl
```

Sources, merged in `src/lib/session-index.ts` (pure):

1. the runner heartbeat (`runtime_snapshots.openTabs` + `panes`, both channels): live PTYs;
2. `orchestration_runs` with a `sessionTab`: lanes, including ended ones (their worktree makes them resumable);
3. `agent_sessions` hook rows: laptop CLI sessions Loki does not own.

`online` means "the PTY is listed in a fresh heartbeat", for a lane as for a
project tab. `/api/control/sessions`, fleet status and the Terminal's tabs
read the same builder.

Routes (cookie or agent token): `GET /api/control/session-index`
(`?machine=&provider=&state=&live=1&cursor=`), and
`GET /api/control/session-index/<id>/transcript?last=N`. The transcript is read
by the runner from the CLI's own log file and kept in the command result, so
it still answers after the PTY is gone.

Starting and steering:

- `/api/inject` and `/api/control/tab-inject` accept `model`, `name`,
  `sessionId` and `session: "resume"`. The model goes to the CLI as `--model`
  at spawn and the label as `--name`; nothing types `/model` (that rewrites the
  shared default).
- A lane tab resolves to its project. Live PTY: deliver (queued to the next
  idle point when mid-turn). PTY gone, worktree present: resume in place.
  Neither: 409 `session-ended`.
- A finished one-off stays open (idle) until close-tab or the idle timeout.
  Idle sessions do not count against the working cap; when the builder is
  full Loki parks the longest-idle session itself and queues the work.

## One status model

`execution-status.ts` owns three things:

1. **Why work is not running** — codes `queued-for-loki`,
   `cloud-builder-private`, `builder-full`, each with the person's line and the
   operator's detail. `classifyExecutionFailure(text)` maps every wording a run
   can carry (the current line, the older "No runner is connected…" refusal,
   the cap refusal) to a code, so old rows are classified without a data patch.
2. **What a session is doing** — `sessionStateOf(...)`: the five states above
   from run phase + PTY liveness + waiting signal. "Queued" is impossible while
   the PTY is live.
3. **Who may see a notice** — `noticeAudience(...)`: operator notices (hook,
   sandbox, cap, duplicates) are never "needs you" cards.

Chat, the project card, the sidebar, the project chip, Home and /approvals all
render from the code, so a new person's first idea reads "Queued for Loki"
everywhere.

## What gets deleted

- `ProviderSignInPanel`'s always-open list (kept as the expanded state of the chip).
- Desktop page title block on /terminal; `TerminalSourceBar` + `TerminalSessionBar` as separate rows.
- The "Close one you are not using" refusal as a person-facing alert.
- Home: the empty "Build next" bar, the Profile/Chat/Home/Terminal pill strip.
- The `git push --no-verify` hint in `.husky/pre-push` (replaced by an audited env override).
- Per-surface failure-string matching for the queued state.

## Lane rules

`.loki/lane-rules.md` holds the standing rules (heavy-step lock, RAM note,
merge-not-rebase, no force, no `--no-verify`). The lane prompt points at it, so
a prompt carries the task only; the Terminal shows the request and folds the
rest.

## Pre-push hook

Scope by the remote tip of the same branch (merge-base only for a new
branch); cache a green result by tree SHA; take the heavy-step lock with an
owner record (tab, pid, heartbeat); waits for the lock or for load do not
count against the watchdog; `LOKI_PREPUSH_OVERRIDE=<reason>` is the audited
way past it.

## As built

Session API (browser session or agent token):

| Call | What it does |
| --- | --- |
| `GET /api/control/session-index` | Every session, paged (`limit`, `cursor`), filtered by `machine`, `provider`, `state`, `project`, `live=1` |
| `GET /api/control/session-index/<id>` | One session: state, liveness, title, model, `lastOutputAt`, `children`, `heavyLockSince` |
| `PATCH /api/control/session-index/<id>` `{title}` | Rename a session; its tab shows the title |
| `GET /api/control/session-index/<id>/transcript?last=N` | The end of its conversation, from the CLI's log; kept after the PTY is gone |
| `POST /api/inject` | Also takes `model`, `title` (or `name`), `sessionId`; answers `model`, `title`, `statusUrl` |
| `POST /api/control/tab-inject` | Also takes `model`, `title`, `session: "resume"`; a lane tab is delivered to, resumed in place, refused with 409 `session-waiting`, or 409 `session-ended` |
| `GET /api/control/commands/<id>` | `held` (`builder-full` with a queue position, or `next-idle`), and `rejected` with the builder's reason |

Decisions made while building:

- **Liveness travels in the heartbeat.** The runner adds to each pane: model,
  label, waiting reason, last output time, child-process count and whether the
  session holds the heavy-step lock. No new table and no migration.
- **Resumable is the server's best knowledge.** A lane is listed
  `ended_resumable` for 14 days after it ended; the builder has the last word
  and answers `session-ended` when the work folder is gone.
- **A full builder holds work, it does not refuse it.** The runner parks the
  session idle longest (never one asking, printing, or holding the lock). If
  none can be parked, the command goes back to the queue and is tried again
  every 45 seconds for up to six hours.
- **A model change waits for idle.** A named model for a live session reopens
  the same conversation on that model when the session is idle; mid-task the
  command is held the same way. Nothing types `/model`.
- **The heavy-step lock has one door.** `scripts/heavy-step.sh` takes it,
  records the owner, keeps a heartbeat and takes over a lock whose holder is
  gone. The pre-push hook and the lane rules both use it.
- **Loki never closes a session that is at work or holds unshipped work.**
  Four places close a session without a person asking: a one-off's tab when
  its run closes, a finished one-off after its idle timeout, any session quiet
  for hours, and the longest-idle one when the builder is full. All four ask
  one rule first (`src/lib/session-keep.ts`, facts from the builder in
  `desktop/src/main/session-work.ts`): a session waiting for the heavy-step
  lock, holding it, or with uncommitted or unpushed work in its own work
  folder stays open. The close is remembered and done once the session is
  free and has been quiet for 30 minutes. A person's close is never asked.
  `scripts/heavy-step.sh` keeps a waiter record
  (`~/.loki/heavy-step.waiting/<tab>.<pid>`) while it waits, because a waiting
  session prints nothing and looked idle; the run's beat carries
  `busy: lock-wait | lock-held`, so the run is not closed as "gone quiet"
  either. This is the fault that ended the first DLE-11 lane with 144
  uncommitted files (item 27).
- **A session running a command it started is at work too (item 27b).** The
  second lane was closed at 21:15 UTC while its full verify ran as a
  background job: nothing printed, the run was closed as "gone quiet". The
  builder cannot see a sealed session's processes, so the session says it
  itself: its launch line starts a small watcher (`src/lib/session-watch.ts`,
  bash and `/proc` only) that writes every 20 seconds how many shells the
  agent has running to `~/.loki/session-live/<tab>`. A fresh record with a
  command running is the keep reason `command-running` and the run's
  `busy: command-running`; a command older than six hours no longer counts
  (a dev server left on). No record, or a stale one, is unknown, never
  "nothing running". The watcher ends with the session and removes its
  record.
- **The salvage pushes to the lane's real branch and says what went wrong
  (item 27b).** When an agent's process ends with work left, the runner
  commits it, pushes and opens a draft pull request
  (`desktop/src/main/salvage-ship.ts`). It pushed the local branch name
  (`dle11-work`); it now pushes the branch the checkout is set to ship as
  (`branch.<name>.merge`, unless that is the default branch), else the local
  name. Every failure goes to the journal with git's or gh's own stderr and
  the branch and commit the work is on, and the run's closing reason says
  "kept on the builder on branch … not pushed: …". A remote whose push
  address is a stop sign (`no-push://github-freeze-…`) is obeyed: the work is
  committed and kept, the push is not sent by another address. Pushing by
  the explicit repository address during the freeze needs the owner's word
  (open question in the pull request).
- **A commit never takes the heavy-step lock.** The pre-commit hook lints the
  staged files only; the lock is for typecheck, lint of the whole tree, builds
  and test runs.
- **node-pty loads when a terminal opens**, not at import, so tests that only
  import the runner's modules run in a lane's sandbox.



### Attach a terminal session you started yourself

On an unsealed builder, set `LOKI_HOME_ZELLIJ_SESSION` in the builder service
environment to the exact name of a running Zellij session, such as
`heidi-dev`, and restart the builder. Start that session in your terminal
emulator under the same OS account and Zellij socket directory as the builder.
Open Terminal in Loki on that builder to join the same Zellij session. Kitty
and Loki are two clients of it. Closing Loki leaves the original session running.

If the named session is unavailable, Loki reports the error. With the setting
unset, Terminal opens the usual Loki home session. Sealed builders continue to
open their isolated home terminal.
