# Loki continuation — engines switch themselves, nothing is lost, everything is attributed

Written 9 Dec 2026 (Zurich). Requirements from G: when one CLI runs out of tokens, Loki switches to the next engine, carries the context, and shows which engine and which machine did what, and when. "Total control via Loki, on Loki." At 20:57 the same day: make it function and look right. Keep the current terminal layout. Correctness and states first.

This file is the checklist. Slice 1 is on `feat/continuation-v1`. Nothing here is on `next` yet.

## Goal

A usage limit on the engine that is working becomes a switch to the next engine that can answer, on the same machine and the same worktree, with the brief in the first prompt. G can see the engine, the machine, the reason, and when it recovers. Context exhaustion is not a cooldown. A missing runner is not a cooldown. An engine that is off stays off until a person turns it on.

## Checklist

Status: **done** means the behaviour is in this branch and covered by a unit test. **partial** means the code is here and unproven on a live runner. **not started** means a later slice.

### A. Automatic switching

- [ ] **CT-A1 Detect a usage limit on a live tab** — *partial.* `src/lib/agent-cooldown.ts` separates usage, context, and a missing runner, and parses a recovery clock. `desktop/src/main/pty-runtime.ts` reads new PTY output, and on a usage line records it in the probe cache. The cloud runner launches through that same module (`scripts/box-runner.ts`). A same-tab relaunch happens only when `LOKI_LIVE_FAILOVER` is `on`. Unset is off, so a missing autopilot reading is not permission to switch. Context exhaustion does not switch.
- [ ] **CT-A2 One ranking, with a recovery time** — *partial.* `src/lib/provider-switch.ts` `resolveNextReadyAgent` is the only ranking. `spentProviders` keeps a provider out until the parsed `recoversAt`. The one-hour window remains only when the message has no clock. A weekly line with no clock stays in the eight-day lookback. `src/lib/provider-choice.ts` folds a failed probe into that map and ignores a busy spawn. Tests: `scripts/test/continuation-slice1.ts`, `scripts/test/provider-switch.ts`, `scripts/test/model-handoff-failover.ts`. Not exercised against a live CX43 inventory.
- [ ] **CT-A3 Visible, editable auto-switch rules** — *not started.* Policy stays in `src/lib/auto-reroute.ts`.
- [ ] **CT-A4 Resume on the same machine and worktree** — *partial.* A switch respawns the same tab and directory (`desktop/src/main/poller.ts`, `src/app/api/control/switch-agent/route.ts`). No new worktree is created by that path. The switch is not yet an activity event with the worktree path.
- [ ] **CT-A5 Cross-machine move** — *not started.*
- [ ] **CT-A6 Rebuild a checkpoint when the old run wrote no summary** — *not started.*

### B. Handoff brief

- [x] **CT-B1 Portable handoff export** — on this branch from the portable-session merge. `src/components/control/SessionHandoff.tsx`.
- [ ] **CT-B2 Structured continuation brief** — *partial.* `src/lib/session-handoff.ts` formats the brief. PRD item and active item are still whatever the caller passes.
- [ ] **CT-B3 Inject the brief into the incoming engine** — *partial.* The incoming first prompt is the brief plus "Continue the active item." (`incomingEnginePrompt`). The poller injects it after a switch. The local switch route writes it when the workspace is ready. The command validator accepts `handoffBrief`. A live auto relaunch has no stored brief, so it sends only that sentence. Not run on CX43.

### Slice 1, absorbed from the engine list

- [ ] **Engine and model on dispatch and bot chat** — *partial.* `loki_dispatch` accepts an engine. The model is passed only when `src/lib/session-model.ts` `modelForAdapter` accepts it for that engine. Bot chat does the same. A Claude family name is dropped for any other engine.
- [ ] **Codex waiting, close, and resume** — *partial.* `src/lib/orchestration/adapters.ts` marks Codex able to detect waiting, detect done, and close. Resume stays `codex resume`. No new Codex screen parser was added in this slice.

### C. PRD binding

- [ ] **CT-C1 Bind a PRD file to a project** — *not started.*
- [ ] **CT-C2 PRD progress panel** — *partial.* The panel from the model-handoff merge is on this branch and is not fed by a live file.

### D. Attribution

- [ ] **CT-D1 A handoff event** — *not started.* No new activity kind.
- [ ] **CT-D2 Engine and machine on every action** — *not started* as a receipt. The activity line can show an engine label, a machine word, and "switched from" when the run payload already has them (`src/lib/activity-events.ts`, `src/db/queries/activity.ts`, `src/components/control/ActivityTimeline.tsx`).
- [ ] **CT-D3 Queued, passed, and deployed stay distinct** — *not started* in this track.
- [ ] **CT-D4 A timeline per machine** — *not started.*

### E. UI

- [ ] **CT-E1 Engine and machine on the active task** — *partial.* Machines and the terminal name the engine. There is still no single header with two independent pickers.
- [ ] **CT-E2 Recovery countdowns** — *partial.* A usage error on a run becomes "Out of limit" plus the countdown on the session (`src/lib/session-index.ts`). The machines row does the same from the probe. No fleet strip, no tick, no hand-back.
- [ ] **CT-E3 One-tap switch** — *partial.* The existing switch path now carries the brief. The terminal rail stays the chooser. Not walked end to end.
- [ ] **CT-E4 Phone and desktop pass** — *not started.* No screenshots in this session.

### F. Browser for every engine

- [ ] **CT-F1 Playwright for the other engines** — *not started.*

### G. Docs

- [x] **CT-G1 Handoff note** — `docs/handoffs/2026-12-09-continuing-across-models.md` is on this branch.
- [ ] **CT-G2 Articles** — *not started.* Publish after a later slice.
- [ ] **CT-G3 Two-engine acceptance on another product** — *not started.* That product's directories were not touched.

## Live UI defects, 9 Dec 2026

Screenshots of the defects were not copied onto this branch. No before/after shots were taken: the pages were not opened in a browser in this session.

- **UI-1** *partial.* Chat is offered only for Claude (`src/config/terminal-modes.ts`). The composer and the empty state use the session's engine label. A foreign model name is dropped before it is shown (`modelForAdapter` in `src/lib/session-index.ts`). Not checked on a live Codex session.
- **UI-2** *partial.* The sidebar, the session list, and the tab strip prefer `statusNote` ("Out of limit · …") when the run's error is a usage limit. A limit that exists only in the probe cache updates Machines, not the sidebar, until a run records it.
- **UI-3** *partial.* Choosing, switching, polling, dispatch, and bot chat all go through `modelForAdapter`. Codex is not started with a Claude family name. Not checked by launching Codex.
- **UI-4** *partial.* The "What's going on?" prompt asks for plain words and forbids a raw shell command as the explanation (`src/lib/terminal-summary.ts`). The model can still disobey. Not checked against a live answer.
- **UI-5** *partial.* Before the first ready frame, a 401 says to sign in, and any other failure says the browser is not available from here (`src/components/screen/ScreenPane.tsx`). A later drop does not replace a picture that already arrived. Auth is unchanged.
- **UI-6** *partial.* A phone opens the terminal. A stored desktop "chat" choice does not override that. A link, or a choice made on this visit, still wins (`src/components/terminal/use-terminal-view.ts`). Not checked at 390px.
- **UI-7** *partial.* A machines row says "Out of limit" with the countdown when the probe is a usage limit, and "sign in again" only when the detail says so. A busy spawn is not "not installed" (`src/app/api/machines/route.ts`). A machine with an open session is online. Not checked against the live probes.
- **UI-8** *partial.* Grok and Cursor stay off until a person turns them on. The row still shows the real sign-in or limit state, and says Loki will not use the tool until it is turned on. Nothing is enabled by this slice.
- **UI-9** *partial.* Activity can show the engine, "this computer" or "Loki Cloud", and which engine a run switched from, when those fields are on the run. There is no new switch event.
- **UI-10** *partial.* One ranking. No second picker. Header, sidebar, Machines, and Activity still read their own queries; they share the cooldown parser and the model filter.

## Build order after this branch

1. Slice 1 — this branch. Land on `next` only through the normal review path.
2. Slice 2 — engine and machine on the active task, visible rules, countdowns.
3. Slice 3 — bind a PRD file, handoff events, attribution.
4. Slice 4 — one claim, checkpoint, cross-machine move.
5. Slice 5 — browser for every engine, and the acceptance journey.

## Guardrails

No force-push. No push to `next` or `main` from this work. No merge in this session. No deploy. Failover for a Claude usage limit stays Claude, then Codex, then Gemini. Grok is not added to that order and is not turned on from here.

## Implementation history

- 9 Dec 2026, 19:34 Zurich. Claude on CX43 stopped at the start. Weekly limit, resets Thu 10 Dec 07:00 Zurich. Nothing from that run is in a commit.
- 9 Dec 2026, 19:36 Zurich. A Codex attempt on CX43 failed. Reason: Loki passed Claude's model name to Codex. Carried: the task, not a commit.
- 9 Dec 2026, 19:41–19:58 Zurich. Codex on CX43 ran, then hit a weekly limit at 19:58. Nothing committed. Resets Mon 14 Dec 14:01 Zurich.
- 9 Dec 2026, ~21:40 Zurich. Grok on the laptop takes over. Carried: the Dev Loki brief, the slice 1 brief, and this PRD.
- 9 Dec 2026, Grok, laptop. Commit `44573d7ad`. One ranking with recovery time, a per-engine model filter, the handoff line on switch, a live usage limit recorded from the PTY, and the session, machines, and activity wording above. Tests run before the commit: continuation-slice1, provider-switch (40), model-handoff-failover, execution-status, activity-words, activity-events (23), desktop-command-validator (17). Screenshots were not taken.
- 9 Dec 2026, Grok, laptop. Commit `671de3e52` formats the files the push gate checks. Commit `33a2a0dee` adds the server-key table (`drizzle/0146_hetzner_keys.sql`), maps a session's machine onto the terminal source, and accepts an engine on dispatch only when it is one Loki can launch. `tsc --noEmit` passed after that commit. The drizzle snapshot was not regenerated, so the next `pnpm run db:generate` must be checked before it emits the table again.
- 9 Dec 2026, Grok, laptop. Commit `7f2bef649` lets the desktop typecheck accept the GitHub commit cache, and moves the model-family check next to the other pure model readers so the desktop bundle does not follow the limit fallback into Playwright. `scripts/check-desktop.sh` passed after that commit. The model-limit fallback tests passed, 13 of 13. Screenshots were not taken.
- 10 Dec 2026, Grok, laptop. Commit `330944f74` restores the Continue in the cloud route the terminal already calls, keeps the machines list off a shared demo, and points the terminal pins at the empty state. Desktop is 0.8.77, above the merge-base at 0.8.76. The release tag is not minted from this session. The unit tests that failed on the killed push, and the 38 the watchdog never reached, passed. Screenshots were not taken.
