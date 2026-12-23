# Progress: every page rebuilt (R134), then the rest of the open PRD

created_date: 2026-12-22
last_modified_date: 2026-12-22
last_modified_summary: Session restart bugs (R134-14) and self-healing sessions (R136) built.

Branch `prd-remainder`, one pull request into `main` with the `hold` label.

How a page is proven here:

1. The page is photographed at 390 and 1920 px by
   `scripts/shots/page-shots.ts`, run in CI by the existing Chrome ledger
   workflow (the `ledger` label): the real app, built and started, with the
   showcase account.
2. It is compared with its 10 Dec sheet for structure, content and states. The
   look is the current shell, not the sheet (R134, design source).
3. After the deploy it is photographed again on the live site. Only then is it
   **done** (R135).

The sheets are private while this repository is public, so the pictures that
show them stay in `/home/ubuntu/loki-proof/R134/` on the Loki Cloud server.
This file and the pull request hold the page's own pictures and the result of
the comparison in words.

Status words: **open** · **built** (in this branch, not photographed) ·
**compared** (photographed and matched to its sheet) · **done** (live proof).

## Pages

The first run of the job sets the starting point; the table is filled from it.

## Open items built in this branch

Status as above; none is **done** until the live proof after the deploy.

| Item | Status | What is in the branch | Still open |
|---|---|---|---|
| R134-14 resume goes to its own worktree | built | runner resumes in the recorded folder; a project tab resumes too; a refusal is shown | live proof |
| R134-14 existing worktree list | built | the runner reports the copies on disk with their branch | live proof |
| R134-14 tab id in the address | built | `c90cb99ea` | live proof |
| R134-14 every stop recorded with its reason | built | unmatched stops written down; a crash near the cap says how full it was | live proof |
| R134-14 restart waits, home terminal | built | the drain names what it waits for; Compute shows it; the home terminal never holds it | live proof |
| R136 sessions heal themselves | partly built | crash, memory and freeze stops resume in place with a brief, at most 3 an hour; bell and phone | hand-off to another AI tool when usage runs out; the kill-a-test-session check on every deploy; live proof |
| R137 sessions don't crash | built, not proven live | a stop for memory needs four believable readings in a row over a minute, and is announced first: the session is told in its own terminal, the person on the bell and phone; an impossible reading starts the count again; stops read "Stopped by Loki: memory X of Y", a crash carries its exit code or signal, a box that ended by itself is not recorded as stopped; tests write into a folder of their own (`LOKI_STATE_DIR`), checked by scripts/test/state-dir.ts; Compute shows each AI tool's version, models and last update; the cloud builder runs the tools' own updates once a day when no session needs them and puts back any version the update removed | the log-only drop-in on the server stays until 24 h of live readings match (server change, not in this PR); a person's own computer shows versions but is not updated by Loki, the tools do that there; live proof |
| R138 every piece of work traces back to its reasons | built, not proven live | each machine reads the logs of Claude Code and Codex, new and old, and sends every prompt given in one of the account's projects within seconds, passwords and keys hidden before it leaves the machine, nothing from other folders; a prompt Loki sent is one record, not two; items named in it are linked and can be corrected; each session is told the id of its prompt for the commit trailers `PRD:` and `Prompt:`; commits are read from each folder's own history and matched by trailer, else by time; the Sessions tab lists what was asked with its outcome and a grade; an item shows whose words it is based on with date and time, its prompts, sessions, commits and their checks; a resumed session starts from the last prompt and the commits since; every number on Compute, and the figures on Money, the PRD page, the home page and the investors page, open where they come from; tests prompt-read, prompt-reporter, prompt-trace, number-sources, and prompt-trace-db on a scratch Postgres | prices in the white paper have no source button (they name /pricing in the text); an item's proof files are not linked; live proof |
| R88 task box in the empty terminal | built | a task typed there starts on the open project | live proof |
| R85 no stale values | built, not proven live | models from each tool's own list, one quota matcher, the full builder held by a reason code and not by its sentence, thresholds set and shown on Compute | text kept from before the codes is still recognised by its words; live proof |
| R93 why this model | built, not proven live | the session shows why its model was chosen and, opened, how Loki read the job and why each other model lost; the effort routing picks is now really used; an attempt that failed at its work goes again on a stronger model or with more effort; earlier results of this account count first, everyone's only as numbers from at least three accounts | live proof |
| R73 cancel one run | built | Cancel on Activity and on the run page; a queued run leaves the queue for good, a run in its own session ends that session, a run in the shared session has its turn stopped; Activity says "Queued" and why; "Stop waiting" and Retry no longer bring work back | live proof on each AI tool (the database queries pass `run-cancel-db` on a scratch Postgres) |
| R71 limits from the real source | built, not proven live | Codex's limits come from its session log, Claude Code's from the status line Loki starts it with (a person's own status line is never replaced); Compute lists per tool and machine each window, share used, reset with weekday, plan, credits, when and where it was read, and marks an old reading; unknown says why | Gemini, Cursor and Grok write none that Loki can read; live proof |
| R86 budget-aware advice | partly built | New session and the session's details (on a phone under ⋮) say the share left, the reset and a cheaper model of the same tool; one tap changes the running session (Claude Code by its command, Codex by the entry in its own list) and the command is shown | not tried on a real Codex list; a stronger model for a hard job; automatic change by policy inside a running session; live proof |
| R56 approval prompts wait for the person | built | an open session that asks for permission, a choice or a sign-in is a line in the Inbox and counts there; opening the line reads the question and its answers from the session's own screen, and a tap answers it; a question that changed is shown again, never answered blindly | live proof with Codex and with Claude Code |
| R37 old drafts | partly built | the home chat dates a draft older than 12 hours, offers Clear, and asks before it is sent | the project card's box; live proof |
| R43 sent, delivered, picked up | partly built | a typed message says Sent, Delivered, Picked up, or Not delivered with "Send again", read from the session's own screen | messages with a file, and notes sent from the PRD page; live proof on each AI tool |
| R99 base branch of a new session | built | an empty box means the project's own default branch, whatever it is called; a named branch is the remote's copy, not an old one on the machine, unless it holds unpushed commits | live proof |
| R72 warning before a stop | built | a live session that passed 80% of its memory (was 85%) says so in the session list and in its details, with what it held, when, and which limit applies | live proof |
| R35 the model a session uses now | built | the runner reads the model and effort from the log of Claude Code and Codex every 5 seconds; the list, the header, the details and a restart use them; a change is sent at once | after `/model` it changes with the next answer, not before it; two sessions in one folder keep the launch model unless the conversation is known; the Working timer; live proof |
| R94 R110 what runs, where | built, not proven live | a check on GitHub names the parts that failed or run now and the tests that failed, read from its log; one place for a pull request's life (its sheet In flight): opened, base, each check with its computer, failed tests, the session on its branch, the label that holds it; every AI tool on Compute says working, waiting or idle; "Nothing is running anywhere" is only said when GitHub was read | live proof |
| R105 R75 why a tool is off | built, not proven live | a tool that is off says who turned it off and when, or that it is parked; a session whose tool is signed out says so above its screen with the sign-in one press away, Cursor included (only where the account turned it on); Grok says to finish it on the screen | live proof |
| R57 R58 the real permission level | partly built | the level shown and kept through a restart comes from the session's own log: Codex's approval policy and sandbox on every turn, Claude Code's mode on every message | changing the level of a running Codex session from Loki; network and connector approvals; Gemini, Cursor and Grok; live proof |
| R76 memory holds explain themselves | built | one start per session; before a start waits for memory the runner closes containers no session uses and starts Loki's own helper services again (never a product's app), and Compute says what it did; after ten minutes the start is offered on your own computer, or moved when the policy says so; a session stopped for memory comes back with a plan that uses less; the limits are shown and changed on Compute and used at the next check | on the server the runner may lack the right to start loki-embed again: then it says so; live proof |
| R92 Loki speaks up, best next step | built, not proven live | one alert and one push when an AI tool runs out, and one when a limit of a day or longer will not last; Compute names the best next step (an answer somebody waits for, a session that went quiet, then the next PRD item of the project closest to done, with where it would run); asked how things stand, Loki answers from the live picture with read times and says what is unknown; a working session that goes quiet for five minutes raises an alert and a push within a minute | live proof |
| R119 a stale Now list | built | the PRD page points out an entry under "Now" that names a merged pull request as open work; a walk with pictures at 390 and 1920 px counts, as well as 390 and 1280 | live proof |
| R74 machine cleanup, ended sessions | built | Compute lists what can go (finished work folders, build output, package caches, stopped session containers, old images) and what stays with the reason, and removes only the list a person confirmed, each item read again first; the result is in Activity with the disk freed; a Claude session with no process left is "Ended", not "Waiting for you" | live proof |
| R61 advice on the level, terminal tips | built | New session says what each level means and what can go wrong, and starts a first session or a live project at "Ask first" with the reason (never for unattended starts); the terminal explains an approval question, an unknown command and a missing program in a line that can be put away or turned off; after 10 answered questions about edits it names the level that asks less and how that AI tool changes it | live proof; Cursor and Grok get no tips (Loki has no list of their commands) |
| R103 stray "Loki · Ready" | built | every open session is reported with the AI tool Loki started in it, found by its folder, also when its process cannot be seen; a tab that already ended is under Earlier only, and one not read yet says "Starting" | live proof |
| R89 handoff when a tool runs out | built | a session stopped at its limit goes on with the next tool in the same folder, with the request, the PRD items and the progress; the switching policy starts it or asks in the Inbox (approve there); Grok always asks; once per limit; Compute says what works, what is out and until when, lists local models and graphics cards, and offers ways to add capacity with the Tlonix and OrangeCat links (per tool, model and machine) | live proof with a tool that runs out |
| R75 Compute answers first | built | "AI capacity now" on top: works, out of limit until when, where the next job goes and whether it waits; the server count no longer counts Loki Cloud twice; an old check says its age; one terminal button per machine, named; counters without a reading are one line | live proof |
| R118 failed automated runs are followed up | built | within minutes a failed run no person sent goes again on the same tool, or on the next one when the limit ran out, when the switching policy says automatic; else it asks in the Inbox with one tap; a run that failed twice, a signed-out tool or a missing folder says so and names the next step; the Inbox and Activity show the reason and what was done | live proof |
| R70 true tool states, no silent switch | built | installed, out of which limit and back when (weekday, Zurich time), signed out, failing, turned off and not installed are separate everywhere; Claude's own "resets Dec 24, 6am (UTC)" is read; when the chosen tool cannot start, the job is held: run it on the offered tool, cancel, or leave it and it starts when the tool is back; only a tool set to automatic takes over by itself, and says so | live proof |
