# Redesign build, 2026-12: what is done, partly done and not done

## Which PRD this build has read

| Read at (Europe/Zurich) | PRD version | What was picked up |
|---|---|---|
| 10 Dec, session start | 5.1 (15:00) | The version the build started from |
| 10 Dec, 23:40 | **5.9 (23:32)** | The PRD moved from 5.1 to 5.9 between 23:00 and 23:32. Read `PRD-CHANGES.md` and the new items: **R12.5** and **R12.6** (shared compute, 7.11), **R5.6** (the PRD page tells the truth and shows the whole PRD), **R5.7** (write and edit the PRD and any text in Loki with any model), **R5.8** (PRD versions while a build runs), **R21.1** (dated context). All six are added to the lists below as not done. No item built so far is changed by them |
| 11 Dec, 02:40 | **5.12 (02:26)** | The PRD moved from 5.9 to 5.12 between 02:10 and 02:26, all three in 7.11 (shared compute). Read `PRD-CHANGES.md` and the whole of the new text. New items, added to the lists below as not done: **R12.7** (the machine profile, software installed and allowed, and the reason shown for each placement), **R12.8** (sharing AI tools, subscriptions, GPUs and Ollama; this build is asked to check each claim against the tools' own documentation and the providers' terms and to record what it found, with sources), **R12.9** (a guest in the owner's terminal who cannot attack the owner, proved by attack tests; open-weight models on people's own hardware; pricing options compared). No item built so far is changed by them. 5.12 also says the code is to be closed: it is still readable without signing in on Gitea; that is Platform's and G's, not this build's |
| 11 Dec, 03:02 | **5.13 (03:00)** | Two changes in 7.11, both read in full. (1) **G's decision, 02:57: build guests using the owner's subscription anyway**, after reading this build's finding that the providers' terms forbid it; keep R12.9's safety requirements and this build's split of trust; tell the owner the risk once; the terms risk is G's accepted risk and the build does not stop for it again. Decision 10 below is closed with it. (2) G, 02:52: a machine that lacks the software a job needs gets it **with the job**, as a ready-made package inside the locked environment, removed afterwards; nothing is installed on the machine itself; an owner can allow no added software. R12.9 is widened; R12.7's rule for missing software now has this as its default |
| 13 Dec, 09:20 | **5.14 (09:20)** | Written by this build at G's request: G's requirements for the Loki terminal (11 Dec 10:39 and 10:41, verbatim) are the new 6.5.1, with acceptance. New items, added below: **R10.1** (the machine's connection never gives up, and is shown), **R10.2** (a view of its own per window, full keys), **R10.3** (a session switcher), **R9.2** (sessions tracked from one list, one writer per worktree), **R12.1a** (the machine reports every session of every AI tool). Version 5.13 is kept beside it |

The check (R5.8): before each new item, at each commit and before saying it is
done, this build compares the PRD's version line with the last row above and
reads `PRD-CHANGES.md` when it is newer.

The one list. Updated at the end of every phase of work; last updated
**11 Dec 2026, about 02:00, by the session on g-latitudee7470**.

**Read first:** three things are wrong in production today, found while
building and fixed on this branch (the section "Found on `main`" below). The
first, that nobody can confirm a waitlist entry, is one small commit that can
be released by itself.

**One thing is released: the PRD page** (pull request #1801, on `main` as
`5c739d7b`). Everything else is on the branch
`fc/3e3e35b2-cb55-4135-a2ed-06f4602bfb19`, pushed, as draft pull request
#1800 into `next`, and is not live. In the PRD's sense no item is Verified
yet: that needs a merged change with passing checks on that commit.

How to read a line:

- **Done** means built, wired into the app and tested here.
- **Partly** means some of it works in the app; the line says what does not.
- **Rules only** means the decision exists as a tested function and nothing
  in the running app calls it yet.
- **Not done** means nothing was built.

Each item's folder holds its evidence and says what is missing.

## What the sessions were

| Session | Where | What it did |
|---|---|---|
| The build session, 10 Dec until 17:56 Zurich | Loki Cloud | Phase 0 notes, the PRD page and its signed-in walk, navigation, flags, the wording pass, the status model, the rules-only items. **Its box froze at 17:56** (R0.5 says why). Nothing was lost |
| The session after it, 10 Dec evening | g-latitudee7470 | The frozen-box watchdog, wired in; this list; the PRD-page-only release, prepared |
| The same session, 10 Dec 22:20 to 11 Dec night | g-latitudee7470 | Through the PRD in order, a first working slice of most items of phases 1 to 3 (the tables below), each with its tests and, where a screen could be staged, its pictures. Every unit test is run before each push since 11 Dec |

## Found on `main` while building: five things that are wrong in production

Not from this build. All five are on `main` and in production today. The
first two are fixed on this branch in one small commit of their own
(`fix(db): a date handed raw to SQL …`) that can be released by itself.

1. **Nobody can confirm a waitlist entry.** The link in the "confirm your
   email" message fails every time. Sign-ups are paused, so the waitlist is
   the only door.
2. **The owner's Revenue card on `/system` never shows.** Its query fails
   every time and the card hides itself on a failure.
3. **A public profile (`/u/<handle>`) named the person's private projects.**
   Its "Fleet activity" list showed the name of every project a run had
   finished on, public or not, including client work the client had not
   agreed to show. Fixed with R24's first slice (the list now holds only the
   projects the page itself shows); it is in the commit for R17 and R24, not
   in the small one.

4. **Activity files the first hour of each day under "Yesterday".** Days
   were cut by the UTC date while the heading and the clock on each line are
   Zurich's, so what happened at 00:22 stood under "Yesterday" with "00:22"
   beside it (until 01:00 in winter, 02:00 in summer). Found on a picture of
   the list; fixed with R13's filters (the day is now the reader's day), and
   the old test, which had the wrong day written into it, is corrected.

5. **Nobody can download Loki Desktop from the live site** (read 11 Dec,
   05:13). `main` serves the installers from Loki's own address since GitHub
   hid the organisation, and the code is live, but the folder on the server
   it serves from is empty: all four installers and the update manifests
   answer 404 ("No such file."). What fills it is `scripts/publish-desktop.sh`
   on `main`, run from a checkout that can reach the server
   (`bash scripts/publish-desktop.sh`, or `--no-build` when `desktop/dist` is
   built). It builds and copies to the server, so it is G's or Platform's to
   run, not this build's. Until then every "Download" button is a dead end
   and no installed Loki Desktop can update.

   The same hiding made **every public link to GitHub a dead end** for
   visitors (G, 05:12: "maybe cause we made repo private": yes). On this
   branch the footer's "GitHub issues", the Support card, Privacy's contact,
   the quickstart and the pull request numbers in the changelog no longer
   lead there, and a guard keeps it so (`no-links-to-the-hidden-org`). Two
   pages are left for G, below (decision 11).

The cause of the first two is the same: a date handed raw to a SQL fragment, which the
database driver cannot write. A test now runs both queries
(`sql-dates-db`) and a guard reads the source for the pattern
(`no-raw-date-in-sql`).

## What this build broke on the way, and repaired

The laptop was too loaded for the push check to run, so pushes went out with
the audited override after a typecheck, a lint and the tests of the changed
files. A run of every unit test on 11 Dec (742 files) found seven that these
commits had broken, and a later check found an eighth. All are repaired; none
had reached `main`.

| What | Since | Repair |
|---|---|---|
| The avatar menu lost its way to "report a problem" when the top bar shows no feedback button | the menus (R7) | Restored: the "Help and report a problem" row opens the feedback panel then |
| The Inbox list said "N things need you" with a count of its own, beside the old front door's | the Inbox list (R8) | The Inbox says "N decisions wait for you"; its list, its badge and the brief share that one number |
| A guard that the story leads the project page | the Sessions tab (R9) | The guard now pins the seven tabs in the PRD's order and the story on the Overview |
| Four guards that read the code by its text (the route list, the health route's build marker, the session-ended order, an unused function) | R5.6, R0.5 part 2 | Brought in line with the code; the unused function is deleted |
| Each visitor report and suggested fix in the Inbox's list linked to an address no page answers (`/feedback/<id>`) | the Inbox list (R8) | A report now opens on the Feedback page with its sheet open (`?focus=`, which the page now reads). A test checks every in-app link these rules build against the list of real pages (`links-are-real-pages`, 120 links) |

| **The app could not be built or started anywhere but on one server.** `next.config.ts` had that server's home folder written in place of "the folder the build runs in". On that server the release would have traced the whole home folder into itself | the first session's commit of 10 Dec (R3, R1, R4), made inside the server's sandbox | Restored to what `main` has. A guard now reads the config for any machine's own path (`next-config-root`). For a worktree whose `node_modules` is a link (how lanes on a laptop are set up) the dev root is worked out from where the link points, in development only; a build is untouched (checked) |

From here on every unit test is run before a push, not only the changed ones.

**How the last row was found, and what it says about this build's evidence.**
No test builds the app, and until 11 Dec 03:30 nobody had started it from
this branch outside that server: every picture in these folders comes from a
component staged in a browser with fixture data. On 11 Dec a dev server was
started from the branch for the first time, against a scratch database with
the four fixture people (nothing of G's, every outside key blanked), and the
page audit was run on the main screens. What it found is in
`R18-preview/README.md`. It is a preview, not the walk of R18: that is on
the release build, by the release's own rules. The draft pull request shows
no checks on GitHub (read 11 Dec, 04:00), so nothing else had built the
branch either.

## Phase 0: capacity and repair

| Item | State | In plain words |
|---|---|---|
| R0.0 Release model in the standing files | Done | `AGENTS.md` says pull requests go to `next` as drafts and the session never merges. What the forge itself does with `next` was not checked |
| R0.4 Containment check | Done | Passed in the first session, on Loki Cloud |
| R0.5 Watchdog, part 1: a frozen session | **Done in code, not yet run on a real box** | A box that stops answering, holds too much memory, or is the largest on a machine out of memory is stopped. Its tab closes, the Terminal says why, Resume starts a fresh box. Rehearsed on the laptop with real processes. Needs one day on Loki Cloud to be proven |
| R0.5 Watchdog, part 2: a PRD resumes by itself | **Done in code, tried against a database, not yet on a machine** | A run marked as a PRD build that stalls is resumed in its own folder and conversation after 1, 5, 15 minutes, three tries in six hours; then it pauses and the owner is told once. Looks every five minutes. It cannot move to another machine or AI tool yet (needs R12.3 connected), and nothing starts a PRD build from a screen yet (R5.2) |
| R0.6 Capacity self-help | Partly | Memory per box is enforced by the runner (with R0.5). Disk and swap are now read from every machine and shown with what needs care. Cleaning files, moving work and the timed wait are rules only |
| R0.1 Session-start gate | Read once | The swap figure was the sandbox's, not the server's |
| R22 Baseline and budgets | Partly | The eight public pages are measured, live (`R22/public-2026-12-10.md`): JavaScript is 224 to 303 kB a page, over the proposed 200 kB everywhere; two accessibility findings, both fixed here. The signed-in screens, the Terminal and the server-side times are not measured |
| R0.1a Capacity cleanup | Not done | Platform's. This laptop: 96% full, 10 GB free |
| R0.2 Bring `next` level with `main` | Done through #1800 | The build branch contains `main` as of 11 Dec, 05:20 (`1b199b0ff`: the PRD page release, then Machines' check queue, Loki Desktop's installers from Loki's own address, and a private site shared in one tap), so `next` gets it when #1800 merges. The last two commits conflicted with this build in nine files, all in Machines and the desktop app; both sides are kept, and this build's desktop changes became version 0.8.78 because `main` released 0.8.77. No separate pull request, to spare the forge a run |
| R0.3 Switching repair | Partly | Its "three false statuses made true" are done on this branch (see R10). Porting the continuation branch is not |

## Phase 1: foundations

| Item | State | In plain words |
|---|---|---|
| R1 Status model | Mostly | One model, one endpoint, one cache shared by every screen (asked every 15 s, never while hidden, old answers said to be old). It now carries disk, swap, stopped sessions, usage per AI tool (out or unknown, never full) and what a machine needs. Machines, the sidebar, the phone menu and the Terminal's machine names read it. Three older endpoints still build their own lists from the same rules; none was deleted |
| R1.1 Flag registry | Done | Every `LOKI_*` name is listed and a test enforces it. Business shows the switches only the owner turns on, with whether each is on (R16) |
| R2 Navigation, redirects, phone equal to desktop | Mostly | Inbox, one menu config, project tabs on the phone. The phone's More sheet and the avatar menu follow the decided order, with the account first and each machine's line (R7). One table holds every old address: `/decisions`, `/history`, `/digests`, `/screen` and the old spellings of sign-in are served from it; `/today`, `/approvals`, `/suggestions`, `/my-feedback`, `/missions`, `/control/workspace` and `/system` keep their pages until the place they go to does what they did |
| R3 Wording pass | **Done** | The test counts the ruled-out sense of each phrase and reads zero: no "engine", no "provider", no "the box", no "Your computer" as a machine's name. Machines are named by hostname where the name is known. The one strings file (for translation) is R3.1 |
| R3.1 Languages | Started | Built: Loki answers in the language the person writes in (one sentence in every set of its instructions); the page's language and direction come from one rule (the account, this browser, the browser's list, English) that never returns a language without a catalogue; a mirrored test language for the walk; system fonts behind Geist for other scripts; a ratchet so left/right layout cannot grow (440 today). The message catalogue exists (`src/messages/en.json`, 175 keys, in the format `next-intl` reads) with a typed reader, and the shell's navigation reads from it: sidebar, bottom bar, More sheet, top bar search, the public header, phone menu and footer, the Help panel and the bell's panel; a test keeps those eleven files free of written text. A long-text test language (about 40% longer) found two defects at once, both repaired: a menu row cut off with "…", and menu names left at the wrong edge on a mirrored page (`R3.1/README.md`). Not built: moving the other 5,165 strings in 544 files, the chooser, converting the 440. Provisional, owner to confirm: the reader is this build's own because `next-intl` is not installed here |
| R4 Must-keep-working tests | Mostly | Every row of PRD 5.1 has a test of its rule. The one-tap links and the shared views were also run against the running app on 11 Dec (`must-keep-working-live`, ten checks: a wrong, expired or gone link answers politely and never sends to sign-in; a shared project opens for a live link and stops the moment it is revoked) (`R4/README.md`). The payment webhook is replayed against a database (the same payment twice grants once and adds no days). Still owed: a valid link deciding its item, a live walkthrough and a shared task |
| R4.1 Test accounts | Mostly | Four fixture people; the member and the client are on the owner's project; a test checks who sees what as each, against a scratch database. Walk accounts on production are not made |
| R5 PRD page, read-only | **Done, not live** | Walked in the signed-in app on a scratch database. A release with only this page is prepared (below) |
| R5.6 The PRD page tells the truth and shows the whole PRD (added in PRD 5.5) | **Mostly** | Five of six points: the time on the version line, Live read from the build production runs, merges on `main` and work on unmerged branches shown, the build's own list shown as a claim, "could not be read" with where it looked, and the full PRD to read by section. Changing the PRD from the page is not built (`R5.6/README.md`) |
| R5.7 Write and edit the PRD and any text with any model (added in 5.7) | Partly | "Change the PRD" on the page and "Change this section" in the reader: the person's words go verbatim to a session in the project, which makes a new version, keeps the earlier one and opens a draft pull request. Not built: choosing the AI model for one change (it runs on the tool and model the project is set to), and texts other than PRDs. Not seen working end to end: no session was started from it (`R5.4/README.md`) |
| R5.8 PRD versions while a build runs (added in 5.9) | **Mostly** | This build records the version it read and checks it before each item and commit (the table above). The PRD page lists the versions from the change list beside the PRD and says whether the build has caught up ("The PRD changed after the build last read it: … not yet read: 5.6, 5.9"). A session started from the page is told to check the version. A message into a session that is already running is not built |
| R21.1 Dated context (added in 5.6, 5.8) | **Mostly** | Every profile line an AI tool receives shows when it was changed and reviewed; a field untouched for 30 days is marked "may be stale"; the profile shows the count and fixes each in one click (Still true, Update, Remove, Review all). The brief, resources and OrangeCat text are not dated yet (`R21.1/README.md`) |
| R5.2 Hand over a PRD | Started | "Start a session for this item" on an item's sheet: one session, told to build that item only, marked as a PRD build so the watchdog resumes it, shown on its item (`R5.2/README.md`). The order of a whole PRD is built as a tested rule (what starts next; an item the build cannot go on with is set aside for the owner, the items that name it wait, the rest goes on), and the page says what is set aside. Starting the next item by itself, the one yes and the release by itself are not built |
| R5.5 PRD suggestions from the build | Started | A build writes its suggestions in `PRD-SUGGESTIONS.md` beside this list and the PRD page shows them under "Suggestions from the build", with the rule that none changes the PRD (`R5.5/README.md`; this build has 14). The review session, the Inbox group and accepting one from the page are not built |
| R5.1 The interactive PRD page | Mostly | On the page: a tap on an arc or a row opens the item with its evidence; filters by status, phase and AI tool; "Next" and starting a session for an item; and four visual aids, each with its question written on it and drawn from the page's own data: the rotorelief (how far along), which machine runs which session, what happened today, and what is holding an item (the unverified items its own text names). Each opens on the whole screen, says the same in words, and nothing moves (`R5.1/README.md`). Not built: "Ask the PRD", and following a merge live |
| R5.3 Controls at the PRD level | Partly | On the PRD page a build session can be watched, sent a note ("do this item next"), paused and told to go on, and asked to stop after its step, the same on a phone and a computer, wherever it runs. A pause is recorded on the build before the session is told, so the watchdog does not take the quiet for a stall and resume it; the page shows it as held by you (`R5.3/README.md`). Move, approve, the notifications, and "waiting for the machine to wake" are not built |
| R5.4 Create a PRD in Loki | Partly | Step 1 of five: "Create a PRD" on an empty PRD tab. The person's words go verbatim, with the time, to a session in the project, which reads what exists, writes version 1 in the shape the page reads (tested with the page's own parser) and opens a draft pull request. The conversation is in the Terminal, not on the tab. Not built: versions and the difference on the page, review passes, mockups per page, phase briefs, starting from Ask Loki. Not seen working end to end (`R5.4/README.md`) |
| R6 Home-screen web app | Mostly | Opens on Loki, says so when offline, install help for the device in hand, push subscriptions carry a platform (additive migration 0148). No install walk on a real phone |
| R21 Context packet | Rules only | Dispatch does not use it yet. Its first step, measuring today's packets, has its tool (`scripts/prd-context-sizes.ts`, sizes only, read-only); the figures have to be read from production by whoever may (`R21/README.md`) |

## Phase 2: the app

| Item | State | In plain words |
|---|---|---|
| R12.1 Machine telemetry and care | Mostly | Disk and swap are in the heartbeat of every machine; the machine card shows them, what needs care with its read time, and each session with its AI tool and state. Platform's checks on the server are fed in for the operator: a scheduled job that keeps failing appears as a suggestion on Loki Cloud, and a full disk says when the automatic cleanup found nothing to remove. A machine that crossed a limit is one line in the Inbox. Cleanup itself is not built |
| R12.3 Auto mode | Started | The choice (candidates, hard filters, scoring, the reason) is tested. Its first use: the watchdog of a handed-over PRD reads which AI tools are signed in and whether the one a build ran on is reported out; it no longer resumes on a tool that is out, and when another could continue it pauses and names it. Nothing moves a build to another AI tool by itself yet, and the scoring is not what picks |
| R7 Shell | **Done but for the walk** | Sidebar foot with one line per machine; the phone's More sheet and the avatar menu in the decided order; the Inbox's count beside Inbox in the sidebar, on the phone bar and in the top bar ("12 need you"), one number read once; search finds sessions, machines and Inbox lines too (`R7/README.md`). The bell is the Inbox's count and opens on its first lines with "Open Inbox", as its sheet draws it; notices stay below, uncounted. "Help and report a problem" opens a panel with a search over the guides, the guides, and the way to report, as its sheet draws it |
| R8 Inbox with the morning brief | Partly | The morning brief and the list of decisions are built (`R8/README.md`). The Inbox has one count: its list, its badge in the navigation and the brief say the same number. The old Today page still counts flagged projects and alerts too, so it can say another number until it is folded in. The decision panel and the redirects of the pages the Inbox absorbs are not built |
| R12 Machines | Partly | The list is built to its sheet; an opened machine shows each AI tool with what pays for it and when it last really answered, and "Check AI tools now"; the cleanup's safety rules are written and tested first, and nothing removes anything yet (`R12/README.md`). Health history, scheduled jobs, the cleanup's runner part and screen, moving work and More power are not built |
| R12.5, R12.6 Shared compute (added in PRD 5.2 to 5.4) | Rules only | The decisions are built and tested as rules: the five sharing modes (a job never starts beside the owner; "ask me" is refused when not answered in time), the move when the owner comes back or the machine goes offline (at once, nobody asked, never to a stranger's machine with secrets, waiting when none is free), which machine (R12.7) and what it costs (R12.9) (`R12.5/README.md`). Nothing runs a job on another person's machine and no screen offers it: that needs the locked environment, storage (a migration) and two real machines |
| R12.7 Machine profile and software for placement (added in PRD 5.10) | Started | The decision is built and tested as a rule: what each kind of job needs (one file of proposals), which machines are dropped and why, own before shared before rented, the soonest to finish, and one sentence with the reason. A machine reports the software a job can need (git, Node, pnpm, Python, Docker, Podman, a headless browser, Ollama) with the time it looked, and its card shows it. A tool that is missing comes with the job and is removed afterwards unless the owner allows no added software (PRD 5.13); today's runner cannot bring software yet, so today's machines say "no software may be added". "Not reported" is never read as zero or as "enough" (`R12.7/README.md`). Dispatch does not use the decision yet; the owner's rules per machine (what may be installed, which jobs, secrets) need storage and G's yes; cost, history and the benchmark are not reported |
| R12.8 Sharing AI tools, subscriptions, GPUs and Ollama (added in 5.11) | Findings written, nothing built | Each of the PRD's claims was checked against the tools' own pages and the providers' terms on 11 Dec (`R12.8/README.md`). Ollama's and llama.cpp's facts hold, with one correction (the RPC coordinator is llama.cpp, not Ollama) and one addition (Ollama's API has no sign-in, so it never listens beyond its own computer). A guest on the owner's subscription is against both providers' terms; G read that and decided to build it anyway (decision 10, PRD 5.13). The engineering is chosen for each case A to G; four corrections are on the PRD page's suggestions (15 to 18) |
| R12.9 Safe sharing of terminals and subscriptions, open-weight models, pricing (added in 5.12) | Started | The five pricing options are compared in writing and each works as a tested rule (`R12.9/README.md`): free and compute credit first, the owner's price with Loki's suggestion as the paid default, demand pricing kept for later inside a band. Paid sharing is off behind the owner's switch `LOKI_COMPUTE_SALES_OPEN`; no code charges anything. The design for a guest's terminal is written, with what this build changed in the PRD's notes and why (the AI tool's process and the guest's shell in separate environments, which G kept; the guest cannot be fully protected from the machine's owner). G decided on 11 Dec 02:57 to build guests on the owner's subscription (PRD 5.13): the owner's switch for it is built as a rule, off by default, with the one warning the owner reads first, and it cannot be turned on until the guest's environment has passed its attack tests. The locked environment and its eight attack tests are not built: they must run on a real machine |
| R9 Projects | Mostly | The project page has the seven tabs in the PRD's order: Overview · PRD · Sessions · Site · Feedback · Share · Settings. Story and Goals are on the Overview, what happened is under Sessions, People became Share; old links still open the right place. The Sessions tab shows every session with its true state, AI tool and machine; the Site tab shows the live address, the pages of the last walk and its findings; "New project" offers the three doors (from GitHub, a folder on a computer, from scratch), each saying what it needs. In the list, a project that is building names the AI tool and the machine building it (`R9/README.md`). The list has the sheet's filters with counts (All, Working, Needs you, Live). Missions folded in and a session's name from its task are not built |
| R10 Terminal | Started | The three false statuses the PRD names are fixed, each with a test: a computer that still reports is never called offline (and is named by its hostname); the header names an AI tool only when the runner reports it running there, never a default; "asking for permission" needs a real question on screen (the 9 Dec Grok case, reported 144 times, no longer triggers it). The rest of the Terminal item is not done. The left arrow key: a cause was found in the code and fixed (several keys typed during a delay went to the session as one write, which an AI tool reads as pasted text; each key is now its own write), tested as a rule, not yet confirmed in a live session. Reported and not reproduced here, because it needs a live session: the terminal's size and a garbled display. An account with no Loki Cloud is told so in the PRD's words, with the way that works today (Loki Desktop on its own computer), not that a runner is "offline" |
| R10.1 The machine's connection never gives up, and is shown (added in 5.14) | Mostly | The runner's connection to the bridge stopped for good after one refused sign-in; it now retries after every failure (a dropped connection: 1 s doubling to 30 s; a refusal: 15 s doubling to 5 min) and nothing but stopping it ends it. A machine that reports while its connection is down reads "Reporting, not connected" with an amber dot, in the menu line, and as a finding that says what it means and what to do (`R10/README.md`). Not seen against a real bridge answering 401 then 200; the fix reaches a machine only with a new Loki Desktop build |
| R10.2 A view of its own per window, and full keys (added in 5.14) | Started | Two parts are built. (1) Nothing is rewritten: the browser turned every line feed of a machine's stream into a new line at column 0, which garbles a full-screen tool; every frame is the terminal's own bytes and reaches it unchanged. (2) Opening a session in a second window no longer resets the first: the machine restarted its stream for every new window, which wiped the screen and scrollback of every window already open; it now keeps the stream and sends the screen marked for the new window only (`R10/README.md`). (3) Keys: a paste over 4,000 characters is cut into writes that fit instead of being refused whole; Ctrl-Shift-V pastes as a paste; the last row is no longer hidden behind a scrollbar. Not built: an own size per window (one session has one size today, and the last window to resize wins; that is what garbles when a local terminal resizes), a direct connection, a rendered screen in place of the replayed bytes. Known: Shift, Ctrl or Alt with F3 is dropped. None of it is seen on a real machine yet |
| R10.3 A session switcher from the terminal (added in 5.14) | Partly | The terminal already had a session list behind a chip, for sessions Loki started. That one list now shows what `claude agents` shows: every session with its state, AI tool, machine and folder, and a third group, "On your machines, started outside Loki", from the machine's census and the hooks (`R10/sessions-*.png`). Not built: opening a session that was started outside Loki (they are listed, with no button and a line saying so), and a key to open the list from inside the terminal |
| R9.2 Sessions tracked from one list (added in 5.14) | Partly | The one session index every screen reads now takes the machine's census too: the AI tool's own name and state replace a hook's guess, sessions nothing else knew of are added, a session in a live Loki terminal's folder stays one row, and a machine that went quiet adds nothing. The rule "one writing session per worktree" is written and tested, and folders already shared show as a finding on the machine. **Provisional, owner to confirm**: the rule warns and does not refuse a second session at start; refusing on a live machine without having seen it there could block real work. PRD 6.5.1 said the hooks' table was unread; the session index already merged it |
| R12.1a The machine reports every session of every AI tool (added in 5.14) | Partly | The machine gathers every AI tool session on it, started by Loki or not: Claude's own list (`claude agents --json`, parsed against the real output of Claude Code 2.1.332 on the laptop) and the running processes of every other AI tool, each with the top folder of its checkout or worktree, at most once a minute, in the heartbeat. The server bounds it; the machine's card lists them with AI tool, state as reported and folder; two sessions in one folder is a finding (`R12.1a/README.md`). Codex and Grok have no list a program can read, so theirs are their processes, state "not reported". Not built: cleaning up hung processes. Reaches a machine only with a new Loki Desktop build |
| R13 Activity | Mostly | Every line names the AI tool and the machine (recorded on each run from now on; older runs say "machine not recorded"); repeated failures collapse into one line with a count; what Loki did by itself (watchdog actions, a machine stopping a session) is listed. The list can be narrowed to one AI tool, one machine or both ("machine not recorded" is offered as what it is), and the address keeps the choice. A line takes a second row on a phone so its AI tool and machine are not cut off. The day a thing is filed under is now the reader's day (it was UTC's; see "Found on `main`") (`R13/README.md`, with pictures). The side panel is not built. The old addresses `/decisions`, `/history` and `/digests` go to Activity |
| R12.2 AI tool and model usage | Started | The one reading and its sentence are built with the rule "missing, stale or unparseable is unknown, never full"; the brief says when an AI tool is out. A subscription's remaining share is read by nothing yet: the PRD's sources are still to verify, and the table is a migration (`R12.2/README.md`) |
| R9.1 Mission, vision and changelog on the Overview | Mostly | The story (mission, vision and the other fields that brief an AI tool), the goals and a changelog are on the project Overview. The changelog is put together from commits, successful runs and reports, with the AI tool where it is recorded; nobody types it (`R9.1/README.md`). The "proposed" mark for a project from OrangeCat, the changelog on the share page and the links from PRD items are not built |
| R14.1 Live status in every AI chat | Partly | In Ask Loki, the terminal's Loki rail and the prompt library's Run sheet, the status line names the current step in plain words (a phrase per tool, never its raw name; "Working on it" only when nothing more specific is known), and the steps it opens to name each tool in order. Marking the current step and a detail per step belong in the shared chat package and are not built; no pictures yet (`R14.1/README.md`) |
| R14 Ask Loki and the composer pickers | Started | Under each answer, who paid: "Answered with your … key" or "Loki's free share"; nothing is claimed where it is not recorded (`R14/README.md`). The composer's AI tool picker with usage and the redrawn chat screens are not built |
| R15 Settings | Partly | Settings has the seven sections in the PRD's order (there were twelve); each old section is a part of a new one and every old address still opens its part; Admin is the operator's only and has a row to Business (`R15/README.md`). Downloading the account's data and deleting the account exist under You. Team and plan to its sheets, the 30 days to undo a deletion, and the notification defaults are not built |
| R16 Business area | Mostly | Business exists at `/admin`, for the owner only (anyone else gets "not found"), in the owner's menus: "Now" cards made from facts, four key figures each with its source, plans and revenue, sign-ups and the waitlist, the switches only the owner turns on. Loki's metrics export for the owner's unified admin is built (`GET /api/admin/metrics`, 404 without its token). What Loki does not record reads "not recorded", never zero (`R16/README.md`). The financial model is built: Finance's rules in TypeScript, matching Finance's own scripts on the real inputs (10 cost lines, 12 plans), with its checks, a what-if and downloads; its costs are read from a file on the server, not the repository (provisional, owner to confirm), and its plans from the same files Pricing reads, so the two cannot differ. The Business reasoning note is written (`R16.2/README.md`): no sale loses money, but included AI is over Finance's 30% rule on Pro and Team, and three places state three different AI shares; four suggestions are on the PRD page (22 to 25). No price was changed. Presentations: the two decks the PRD names exist as drafts whose words are the site's own and whose numbers are read from their sources (a test fails on a typed number), with a viewer to the sheet and an owner-only preview; sharing by personal link stays with OrangeCat's room, and a deck cannot be opened from such a link yet. The business model write-up is on Business in the PRD's five sections, composed from the pricing copy, the price list, the payments switch and the model rather than typed (`R16/README.md`). Not built: opening a deck from a personal link, owner price changes from Business (R16.2 point 3), and the added views of Part II |
| R12.4 The auto-mode record and its display | Started | On the PRD page, a build the watchdog paused shows as Held on its item with the watchdog's own sentence (which AI tool could not continue and which could), and a build names the machine that really took it. The record per item (tool, model, effort, reason), the quality evidence and the Settings table are not built |
| R11 Browser walk, R16.1 to R16.3 | Not done | The walk through a site exists as "Review" on a project (now reached from the Site tab); it is not redrawn to the `browser-*` sheets |

## Phases 3 and 4

| Item | State | What |
|---|---|---|
| R17.2 The journey before and around sign-in | Partly | After signing in a person never lands on an auth page; the old addresses (`/chat`, `/login`, `/signin`, `/signup`, `/register`, `/welcome`) go to today's route in one hop; a sign-in that found no account is told so on the waitlist page; while sign-ups are paused the sign-in card offers the waitlist; onboarding opens with a welcome; signing out ends on a "See you soon" page; one prompt says "You were signed out" when the session ended, keeps what was typed and closes when signed in again (`R17.2/README.md`). The Caddy rule for invitations needs G's yes; Google through the shared sign-in, the pinned account package and the walks are not done |
| R17 Public and account pages | Started | One story while sign-ups are paused: the public header, the phone menu, the landing and the block that ends each page offer "Join the waitlist" instead of "Start a project", from one function; the landing no longer says "Free" while nothing can be started (`R17/README.md`). The landing's first screen while paused is drawn to its sheet: an email field and "Join the waitlist" where the composer was, the quiet links under it, and no counters (provisional, owner to confirm: the demo link and removing the counters are suggestions D58 and D52). The header, the footer and the phone menu now read one list (five header places; Product, Start, Company), drawn to their sheets, and a browser test shows the phone menu reaches every place a computer does; before, it left out five. Pricing's words while closed, the other pages' redraw to their sheets and the content pass are not done |
| R24 Builder profile | Started | The profile counts the work: public projects, changes shipped in 30 days and twelve weeks of shipping, from finished work on public projects only; the activity list no longer names projects that are not public (`R24/README.md`). Reading name, photo, bio, follow and message from OrangeCat, the work updates and the owner's switches are not built |
| R17.1 Content pass | Started | The content list is begun (`R17.1/content-list.md`): every public page searched for the claims the PRD rules out, with what was found, what changed and what is left. It is not yet a page-by-page read, and pricing's words wait for G. Every public link to the GitHub organisation, which is hidden from visitors, is gone from the footer, Support, Privacy, the quickstart and the changelog, with a guard; the License page and "build from source" wait for G (decision 11) |
| R23 The widget walk | Not built as the PRD describes | Read in the code, not tried: three parts of it exist under other names. The widget's watch mode keeps a trail while the owner clicks through their own site and files what failed ("I click, Loki watches", for the owner only). "Watch the fix" walks a shipped change on the live site with a moving pointer (the re-walk). "Review" on a project is Loki clicking through the site and listing findings. What the PRD adds is not built: the two choices offered from the widget itself, for a visitor, with the walk attached to the report |
| R18, R18.5, R19, R19.5, R20 | Not done | The walks need the running app; the release is not this session's. No release was attempted |

## The PRD-page-only release (done)

Merged to `main` as `5c739d7b` (#1801) on 10 Dec and deployed by the release
path, not by a build session. It adds the "PRD" tab to every project page
and `GET /api/v1/projects/:id/prd`. To show the redesign PRD in production
the server still needs `LOKI_PRD_PRIVATE_ROOT` set to a folder holding
`loki/loki-redesign/LOKI-REDESIGN-PRD.md`, for as long as the PRD stays out
of the repository; whether that is set was not checked from here.

## Urgent, found 13 Dec: the live site may be asking for status in a loop

Found by running this branch as the real app on 13 Dec, about 10:25: **8,267
requests to `/api/v1/status` in a few minutes**. The cause is in the status
store this build wrote (R1), and it is in the snapshot released to `main`
on 11 Dec (#1803), so it is on the live site:

- the status hook handed React a new subscribe function on every render, so
  React unsubscribed and subscribed again after every answer;
- the store asks at once whenever its first reader arrives.

With two or more readers on a page nothing happens. With exactly one (a
phone has no sidebar, so that is the likely case there) every answer
triggers the next request: about two a second, for as long as the page is
open.

Fixed on this branch at both ends (the hook hands React the same functions;
a reader that comes straight back does not ask again), with a test that
re-subscribes two hundred times and expects one request. Seen in the real
app after the fix: 28 status requests for 28 page loads.

**This one fix is worth releasing by itself, ahead of the rest.** It is two
small files (`src/hooks/use-status.ts`, `src/lib/status/store.ts`) and its
test (`scripts/test/status-store.ts`). I have not looked at the live
server's request log, so I cannot say how many requests it really gets.

## Decided, 14 Dec (G: "decide the common-sense ones for me; ask me only what you really need")

Every item below was decided by the build on 14 Dec, except 11, which G
answered himself. The numbers are those of the list after this section, which
is kept as the record of what was asked.

| # | Decision | Why |
|---|---|---|
| 1 | **A page growing past its measured size fails a check.** The 200 kB target stays written down; the measured sizes are the baseline and may only fall or hold  **Built 14 Dec** (`R22/README.md`) | The same ratchet the fleet uses for shared code: it cannot get worse unnoticed, and nothing fails today |
| 2 | **Keep what is built:** an account that set a PIN keeps its row; a member without one is not offered one | Nobody loses what they have |
| 3 | **Remove the soft memory limit on the server's runner group. Done 14 Dec:** `MemoryHigh` is now `infinity` on `builds.slice` (it was 5G) and on `loki-box-runner.service` (it was 5 GiB, set by `set-property`); `MemoryMax=6G` stays, so live apps are still protected. Undo: restore `builds.slice.d/50-builds-limits.conf.bak-20261214` and `systemctl set-property loki-box-runner.service MemoryHigh=5G` | It is what turned one heavy step into an hour of silence; Loki's own script sets a ceiling |
| 4 | **Prove the watchdogs on a real box**: one day in "log" mode on Loki Cloud, then a box frozen on purpose | Needs a real machine and a day; scheduled, not waited on |
| 5 | **Today stays until the Private area's landing shows the calendar, commitments, habits and check-ins**; then `/today` redirects to the Inbox. The Inbox gets the flagged projects and urgent alerts first, so there is one count. **The Inbox part is done 14 Dec** (`R8/README.md`) | Redirecting now would take those out of daily reach |
| 6 | **The two Missions filters ("Needs a plan", "Reported done") come to the Projects list first**, then the redirect is turned on. **Done 14 Dec** (`R9/README.md`) | The redirect is written; the filters are all Missions still has that Projects lacks |
| 7 | **The company's cost and fee numbers stay out of the repository** (it is public) and are read from the file on the server | Public repository |
| 8 | **The waitlist fix is already released** (it shipped in #1805) | Nothing to do |
| 9 | **The 347 leftover files in `/tmp` were cleared (1.3 GB of memory).** They are a terminal-UI library (Zig) that an AI coding CLI unpacks on every start and never removes; the newest was from 03:49 that day and none was in use | Not this build's; found and cleared |
| 11 | **G, 14 Dec: Loki's code stays public (MIT) for now; decide again when customers arrive.** The six "open source" lines on the site stay true as they are. `/take` and "build from source" stay; the repository is readable without a sign-in | Matches what is true today, and the repository's free GitHub checks and builds depend on it being public |

Also, 14 Dec: **every recommendation in section 12 of the PRD is adopted**
(prices, limits and anything that charges stay behind flags; nothing is
switched on). D59, the temporary rule sending `/invite*` to the waitlist, no
longer exists on the server (removed 11 Dec): an invite link shows "Join Loki"
and the accept call answers.

## For G to decide (written down, not waited for)

1. **The JavaScript budget: provisional, owner to confirm.** The proposed
   200 kB a page is already missed by every public page (224 to 303 kB).
   Default taken: 200 kB stays the written target and nothing fails on it;
   the measured sizes are the baseline. Measuring again needs a full build,
   which this build does not run on the laptop. Say if a page growing past
   its baseline should fail a check instead.
2. **Members and the Private area: provisional, owner to confirm.** The PRD
   says owner only at opening (D31). Default built: an account that already
   set a PIN keeps its row, so nobody loses what they have; a member without
   a PIN is not offered one. Say if existing members should lose it too.
3. **The soft memory limit on the server's runner group** (R0.5): remove it.
4. **One day of the frozen-box watchdog on Loki Cloud in "log" mode**, then a
   box frozen on purpose, to prove both watchdogs on a real machine.

5. **Folding Today into the Inbox: provisional, owner to confirm.** Default
   taken: Today stays. The PRD redirects `/today` to the Inbox.
   Today also holds the calendar, commitments, habits and check-ins, which
   the PRD places in the Private area. Redirecting it now would take those
   out of daily reach, so Today is left as it is and the Inbox does not yet
   use Today's sentence ("N things need you"). Say whether Today may go once
   the Private area's landing shows those, or earlier.
6. **Missions: provisional, owner to confirm.** Default taken: the pages
   stay for now. The PRD folds `/missions` into Projects. Checked twice on
   11 Dec. **My first reading was wrong** (it said the Continue action and
   the latest handoff were only on a mission's page). Read again against the
   code: a project's page already starts the next move with the same action
   ("Make it happen", the same two kinds) and lists each handoff's "done"
   and "next" under Recent work. The one thing only a mission's page showed
   was the handoff's line on its tests; a project's page shows it now.
   What Missions still has that Projects does not is a view, not an action:
   its list can be filtered to "Needs a plan" and "Reported done". The
   redirect is written and waits (`src/config/redirects.ts`); turning it on
   also takes the entry out of the navigation. Say if those two filters
   should come to the Projects list first.

7. **The financial model's numbers: provisional, owner to confirm.** The
   PRD puts the inputs of Finance's model in `src/config/business/model.ts`.
   They are the company's costs and fees, so they are **not** in the
   repository. Built on that default (11 Dec): Business reads Finance's
   inputs as JSON from a file on the server (`LOKI_BUSINESS_INPUTS_FILE`)
   and shows the model from it; with no file it says the inputs are not on
   this server and shows no figure. To see the model live, put the file on
   the server and name it (`R16/README.md` says how to make it from
   `inputs.yaml`). If G would rather have the numbers in the repository
   once it is closed everywhere, it is one function to change.
8. **Release the waitlist fix first.** It is one commit and independent of
   the redesign.

9. **The laptop's disk: 3.5 GB of leftover files in `/tmp`.** On
   g-latitudee7470, `/tmp` holds 870 files named `.<letters>-00000000.so`, 4.2
   MB each, one made every five minutes since 8 Dec and never removed (read
   11 Dec, 02:22; the disk had 6.4 GB free). They look like a library a
   program unpacks each time it starts. They are not this session's, so they
   were not touched. Platform or G: find what starts every five minutes, and
   clear the ones no running program uses. It grows by about 1.2 GB a day.

10. **Decided by G, 11 Dec 02:57: a guest on the owner's Claude or Codex
    subscription is to be built.** This build had not built it, because the
    current terms of both providers forbid it (`R12.8/README.md`, with the
    pages), and wrote it here. G read that and decided: "Build guests using
    the owner's subscription anyway." (PRD 5.13). The terms risk is G's
    accepted risk; it is recorded here as such and not raised again. What
    G's decision keeps: the safety requirements of R12.9, the split between
    the AI tool's process and the guest's shell, one plain warning to the
    owner before they turn it on, and off until they do. Built so far: that
    warning and the owner's switch as a rule, which refuses to turn on until
    the guest's environment has passed its attack tests (`R12.9/README.md`).
    The three ways within the terms stay in the product as well.

11. **What the site says about the code, now that it is closed.** The site
    still says the code is open, in six places, and none is a wording
    question:
    - the **landing page's first line**, above the headline: "Free while in
      beta · Open source" (with sign-ups paused this build shows only "Open
      source"), and the same words on the **picture shown when the site is
      shared**;
    - the block that ends each public page: "Open source under the MIT
      licence";
    - the **License** page: "Loki is released under the MIT License", with a
      link to a `LICENSE` file no visitor can open;
    - **`/take`**: "Start your own copy of an open-source Bitbaum project …
      MIT, no permission needed";
    - the **whitepaper**: "Because Loki is MIT-licensed, running it on your
      own infrastructure is possible";
    - **Download**: "Build the desktop app from source", with a `git clone`
      that now asks for a sign-in.

    The repository's own `LICENSE` file is MIT too. To decide: what licence
    the site states from now on, whether `/take` and building from source
    stay, and what the landing's first line says instead. This build changed
    none of them (legal meaning is a stop point of R17.1); each is one line
    to change once decided, and they are listed in
    `R17.1/content-list.md`.

## Where I disagree, with reasons

1. **The watchdog acts by default.** The older lane reaper only logs. A frozen
   session's whole cost is that nobody is told, and stopping a box loses no
   work (`R0.5/README.md`).
2. **The soft memory limit on the server's runner group should go.** It is
   what turned one heavy step into an hour of silence. Loki's own script
   already sets a ceiling without one. This is a server change and G's.
3. **The PRD page should not go live alone as "the redesign".** It is honest
   but it will read 0 of 62. I would release it (it is small and safe) and say
   so in the same message, rather than wait for the whole branch.
4. **`next` should be brought level with `main` before more work lands on
   it.** It is 5 pull requests behind and merges cleanly today. Every day
   makes the final squash harder to read.
5. **Sharing the owner's subscription with a guest (decided otherwise by G,
   11 Dec 02:57).** Said once, for the record: this build would have built
   the three ways the terms allow first (open-weight models on the owner's
   hardware, the guest's own subscription, a paid seat), because the risk
   falls on each owner's account, not on Loki. G decided to build it with a
   warning to the owner. It is G's to decide and it is being built G's way.

