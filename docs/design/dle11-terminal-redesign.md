# DLE-11: Terminal and sessions redesign

Design pass, written before the code (5 Dec 2026). Scope: the 15 items of the
DLE-11 brief, the 8 slices of the session-steering brief, and QA items 16–21.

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
