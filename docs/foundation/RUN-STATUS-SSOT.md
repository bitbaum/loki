# Run status SSOT (all surfaces)

Cato 2026-09-17: one canonical status language for **Feedback, Terminal, Activity, Watch, Chat** — and any future surface. No second “is it alive?” bit per panel. Dual local/cloud Runner must not invent different status vocabularies.

## The six statuses (operator-facing)

| Status | Meaning | Who acts | May show as Working? |
|--------|---------|----------|----------------------|
| **Queued** | Job is on a builder queue, not claimed yet | Machine (wait) | No |
| **Starting** | Claimed; PTY up; prompt submitted or about to be; **not** yet generating | Machine | No |
| **Working** | Post-prompt evidence the agent is **actually generating** (one alive bit) | Machine | Yes — only this |
| **Needs you** | Blocked: inject-no-generate, quota, login, Runner offline, trust dialog | You — one CTA | No |
| **Done** | Finished with evidence: PR, merge, deploy and a live URL | Nobody | No |
| **Failed** | Run ended dead; cause recorded | You — Retry or switch | No |

`STUCK` in code maps to **Needs you** in the UI (same waitingOn=YOU), unless it is a pure timeout with a clear Retry CTA — still not “Working.”

**In code:** `canonicalStatus(work, {liveUrl, feedbackId})` in
`src/lib/feedback/canonical-status.ts` is the one mapper from `work.phase` to
these six, plus `cause` (a stable code), `reason` (the cause in a sentence),
`nextAction` (`kind`, `who`, `label`, and `request`, the exact call when there
is one) and `evidence` (PR, merge, deploy, live URL, Loki's look). The status
route, Watch and the reporter view read it; a surface that re-derives the word
is wrong.

Honesty rules for agent callers, pinned by `scripts/test/canonical-status.ts`:

- **Failed and Needs you always say why and what next.** `reason` is a sentence
  and `nextAction` is never `wait` or `none`; a retry carries
  `request: POST /api/feedback/<id>/dispatch` (an offline builder:
  `POST /api/control/reroute` with its `commandId`). No id given, no path made up.
- **Done is earned.** It needs a pull request, its merge, a deploy seen, and a
  live URL, all in `evidence`. A report marked done without them reads
  **Needs you**, cause `done_unproven`, with `missing` listing which of
  `pr merge deploy live_url` is absent and the next action to confirm the live
  page. A pull request that is another run's is not proof. A pull request or
  push is a run's only when it is on one of the run's own branches
  (`lib/run-branches`: `loki/run-<id8>`, its worktree branch, and every
  branch its runner reported the agent's checkout on); "the newest one opened
  since the run started" is not an attribution, and `main` is never one of
  them. The evidence finder (`lib/github-evidence`) and the delivery track's
  own read of the repository (`lib/repo-progress`, the "Pushed: …" line and
  the track's pull request) both apply it. The window ends 15 minutes after
  the run finished. The fix ledger applies the same rule before it reports a
  pull request as the run's, and only merges or drafts one that is on the
  run's own branches; a runner too old to report branches is still credited
  with the pull request its handoff names. Evidence recorded before it
  carried its branch is checked with GitHub once and removed when it is
  another branch's. Pinned by `scripts/test/run-branches.ts` and
  `scripts/test/run-evidence-ownership.ts`.
- **Only a feedback fix owes a change.** Any other run (a question, a
  read-only check, a one-off) that finished well with nothing pushed is
  **Done**, cause `finished_no_change`, next action none
  (`canonicalStatus(..., { expectsChange: false })`, from `run-track-load`).
  A pushed branch with no pull request still reads Needs you. Pinned by
  `scripts/test/probe-path.ts`.
- **An open pull request or a deploy under way is Working**, whoever's move it is.
  Never Done, never Needs you.
- **Closed without a change is Failed**, cause `closed_without_change`, empty
  evidence, and a next action to reopen it by building again if it is still
  wanted. It does not read as a successful Done.
- The reporter's state comes from the same call with the same live URL, so a
  reporter and an agent never read different words for one report.

## The one alive bit

**Working ⇔** post-prompt PTY/Terminal frames show generation (not boot redraw, not a progress timer alone).

Every surface **reads** `work.phase` (and the same run id). They do not re-derive Working from:

- progress heartbeats alone,
- peek SSE connected with no frames,
- Activity rows from a *previous* Failed run.

**Working and Needs you need an agent that is there** (`src/lib/run-status.ts`, applied once in `lib/run-track-load`, so `/api/control/sessions`, Watch, and the run and command routes read the same word):

- A **finished** run is Done or Failed. What is left to do with its change (review the pull request, look at the live page) stays in `nextAction` and on the track.
- An **open** run whose agent the runner no longer has (a fresh runtime snapshot, taken after the prompt was delivered, does not list the run's tab; or the runner reported the agent process ended) is **Failed**, cause `agent_gone`, next action "Agent exited without answering; Retry".
- When the runner cannot tell (stale or older snapshot), nothing changes.

**A session is not its project's newest run** (`openSessionOf` in `src/lib/session-index.ts`, read by the session index and by `/api/control/sessions`). A project's tab keeps its name from one session to the next. When the newest run has closed and the tab is open:

- If the session is working or asks something, the row says that, not how the run ended.
- If the session that run was in has ended since (the runner's record of ends, unless Loki resumed it), the run is another session's: the row takes nothing from it.

**A run that pushed to an existing pull request has that pull request as its result** (`prCarriesRunWork` in `src/lib/feedback/auto-ship.ts`). Proof is a commit made on it during the run, and either the run's own branch or the commit its handoff reports. A pull request that is only mentioned is still not the run's, and Loki does not merge or redraft one it did not open.

## Mapping (code today → SSOT)

| Code phase (`work-phase`) | SSOT label |
|---------------------------|------------|
| `not_started` | (no status chip — Implement) |
| `queued` | Queued / Starting (badge label) |
| `working` | Working — **only** if alive bit true; else demote to Needs you / Starting |
| `stuck` / inject-no-generate | Needs you |
| `failed` | Failed or Needs you (cause decides) |
| `needs_verify` | Needs you (Check live / Confirm); Working while a PR is open or a deploy runs; Failed when the PR closed or the deploy failed |
| `done` | Done only with PR + merge + deploy + live URL on record; otherwise Needs you (`done_unproven`) |
| `archived` | Failed (`closed_without_change`) |

Inbox groups stay: Needs you = YOU; Under way = MACHINE (Queued|Working only).

## The delivery track (Watch, and the chat card)

Status answers "is it alive?". It does not answer the question the person who
sent the change is asking — "is it going to appear on my site, and where is
it now?" — and on 2026-10-17 an owner watching a healthy run ("Claude Code is
working · started just now", a narrated headline) did not believe it, while
GitHub already held the branch and the pull request.

So Watch also draws the **delivery track** (`lib/run-track`, pure; rendered by
`components/projects/RunTrack`): six fixed stages, each one done / now / next /
needs you / failed, with one sentence for the whole:

| Stage | Done on | Never on |
|---|---|---|
| You asked | the run exists | — |
| A builder picked it up | a `claimed` / `launched` / `submitted` / `generating` event | time passing |
| The agent made the change | a `generating`/`progress` event, then a push or PR | the narrated headline |
| Pull request opened | the PR seen on GitHub (`payload.evidence`, found while the run is live by `lib/run-evidence-live`, or the fix ledger) | the handoff's prose alone |
| Checks passed and merged | the fix ledger's `merged`/`deploying`/`deployed` | — |
| Live on `<site>` | the fix ledger's `deployed`, with Loki's look under it | a green CI check |

Every stage carries `at` (when it happened or began) and `facts` (which
builder, which pull request, which deploy run, what Loki saw); the page turns
the whens into "took 1m 20s" per stage and a one-second clock on the stage
happening now (`stageTimings`), and a tap on a row opens its facts — for the
working stage, the agent's screen as Watch last saw it. After the run, the
same card plays the pull request's Walkthrough (`lib/feedback/fix-note`, now
asked of every project dispatch too, not only visitor fixes).

**One loader, every surface.** `lib/run-track-load` gathers the track for a
run — events, the runner's snapshot, what was asked, the branch or pull
request found on GitHub while the run lives (`run-evidence-live`), the
commits and the state of the checks on it (`repo-progress`), and after the
run the fix ledger through merge, deploy and Loki's look (`run-follow`). The
Watch route (`/api/projects/[id]/watch`) and both live-status routes the chat
card polls (`/api/orchestration/runs/[id]`, `/api/control/commands/[id]`)
call it and carry `track`. While the run is open, the status fields those two
routes return beside it (`status`, `label`, `detail`, `tone`) are read from
the track too (`track.live` and `track.summary`, through
`alignLiveViewWithTrack` in `lib/dispatch-status`): Queued until a builder
claims it, Starting until the agent prints after the prompt, then Working,
or Needs you. An open run is never "Delivered to agent" on a runner's ack
alone, and a run that went through the queue is judged by its own command
row, not assumed executed (`scripts/test/one-run-status.ts`).
`components/projects/RunTrack` draws the track in both
places, and `components/projects/RunLook` shows what Loki saw (verdict,
evidence, the page before and after) under it. Until 2026-10-17 the chat card
had its own list (`run-milestones`: picked up → pushed → PR → checks) read
from different facts, so a person moving from the chat to Watch read two
stories about one change. The commits now ride the working stage as facts
("Pushed: …", in the builder's words) and a red check is the merged stage in
the needs-you state, before the fix ledger has caught up.

Watch polls every 10 s after the run closes until the track settles (live and
looked at, closed without merging, or nothing reached GitHub), and not after;
the chat card does the same, slower. A stage is never claimed on the clock:
"merged" means GitHub said so.

## Builder channels

Status SSOT is **channel-agnostic**. “Waiting for cloud builder” vs “this computer” is a **detail** on Queued/Needs you, not a separate status family. Prefer cloud-first always-on Runner as default home; local is override for laptop-locked projects.

## Done when

Walk: Feedback Working ⇔ Terminal shows post-prompt agent output. Inject fail ⇒ Needs you on Feedback and Activity with one CTA — never Working beside a dead inject. Same labels in Terminal rail and Activity.
