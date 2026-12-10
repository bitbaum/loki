# Redesign build, 2026-12: what is done, partly done and not done

The one list. Updated at the end of every phase of work; last updated
**10 Dec 2026, evening, by the session on g-latitudee7470**.

**Nothing here is merged, released or live.** All of it is on the branch
`fc/3e3e35b2-cb55-4135-a2ed-06f4602bfb19`, pushed, as draft pull request
#1800 into `next`. In the PRD's sense no item is Verified: that needs a merged
change with passing checks on that commit.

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

## Phase 0: capacity and repair

| Item | State | In plain words |
|---|---|---|
| R0.0 Release model in the standing files | Done | `AGENTS.md` says pull requests go to `next` as drafts and the session never merges. What the forge itself does with `next` was not checked |
| R0.4 Containment check | Done | Passed in the first session, on Loki Cloud |
| R0.5 Watchdog, part 1: a frozen session | **Done in code, not yet run on a real box** | A box that stops answering, holds too much memory, or is the largest on a machine out of memory is stopped. Its tab closes, the Terminal says why, Resume starts a fresh box. Rehearsed on the laptop with real processes. Needs one day on Loki Cloud to be proven |
| R0.5 Watchdog, part 2: a PRD resumes by itself | Rules only | After a stop a person still presses Resume. Needs an additive migration for the resume count |
| R0.6 Capacity self-help | Partly | Memory per box is enforced by the runner (with R0.5). Cleaning files, moving work and the timed wait are rules only |
| R0.1 Session-start gate | Read once | The swap figure was the sandbox's, not the server's |
| R22 Baseline and budgets | **Not done** | Needs the app running with data and room for a production build |
| R0.1a Capacity cleanup | Not done | Platform's. This laptop: 96% full, 10 GB free |
| R0.2 Bring `next` level with `main` | Not done, ready | `main` merges into `next` with no conflict (checked 10 Dec). Nobody has opened it |
| R0.3 Switching repair | Not done | |

## Phase 1: foundations

| Item | State | In plain words |
|---|---|---|
| R1 Status model | Partly | One model, one endpoint, and the Machines page reads it. Five other places still work out their own answer |
| R1.1 Flag registry | Done, not shown | Every `LOKI_*` name is listed and a test enforces it (73 names). No Business page shows them yet |
| R2 Navigation, redirects, phone equal to desktop | Partly | Inbox, one menu config, the phone's menu equal to the computer's. The folder lists what waits |
| R3 Wording pass | Partly | "AI tool" replaced "engine" where a person reads it. A test stops new uses. Still counted: engine 40, provider 59, your computer 160, the box 13 (an upper bound: some are allowed uses) |
| R3.1 Languages | Not done | |
| R4 Must-keep-working tests | Partly | One test pins every address (521 routes, 28 background jobs). The per-flow tests are not written |
| R4.1 Test accounts | Partly | Four fixture accounts for a scratch database. Nobody signs in as the member or the client yet |
| R5 PRD page, read-only | **Done, not live** | Walked in the signed-in app on a scratch database. A release with only this page is prepared (below) |
| R5.1 to R5.5 | Not done | Suggestions this build would have filed are in `R5.5/` |
| R6 Home-screen web app | Partly | Opens on Loki, says so when offline. No install walk on a phone |
| R21 Context packet | Rules only | Dispatch does not use it yet |

## Phase 2: the app

| Item | State | In plain words |
|---|---|---|
| R12.1 Machine telemetry and care | Rules only | Suggestions are tested. Machines do not send disk or swap yet, and no screen shows them |
| R12.3 Auto mode | Rules only | The choice is tested. Nothing calls it |
| R7 to R11, R12, R12.2, R12.4, R9.1, R13 to R16.3 | Not done | |

## Phases 3 and 4

R17, R17.1, R17.2, R23, R24, R18, R18.5, R19, R19.5, R20: not done. No release
was attempted.

## The PRD-page-only release (prepared, not opened, not merged)

G asked for the PRD page online as soon as possible. Releasing all of this
branch for that would also release the new navigation and the wording pass,
which have not been walked on a phone.

- **What it is:** the four commits that make the PRD page, on top of `main`
  (`67eb32ef`), plus one line that lists the new address for the demo
  sandbox. It is the branch `release/prd-page-only` on GitHub, at `84680c8f`,
  pushed by another session on this laptop the same evening. This session
  built the same branch on its own, found that one already pushed and one
  fix ahead, and dropped its copy. No pull request is open for it.
- **What it adds to the app:** one new tab, "PRD", on every project page, and
  one new read-only address, `GET /api/v1/projects/:id/prd`. No migration. No
  existing page changes. A project with no PRD shows "no PRD yet".
- **Checked, 10 Dec:** this session's copy (the same four commits) passed
  the typecheck and the six PRD tests. The pushed branch's last two commits
  say its full verify was re-run; this session did not see that result.
- **What it needs to show the redesign PRD in production**, none of it mine:
  1. the branch opened as a pull request into `main` (it goes
     around `next`, so it is G's call under the release model);
  2. `LOKI_PRD_PRIVATE_ROOT` set on the server to a folder that holds
     `loki/loki-redesign/LOKI-REDESIGN-PRD.md`, for as long as the PRD stays
     out of the repository;
  3. the repository address filled in on the Loki project.
- **What it will show on day one:** 62 items, every one "Not started", because
  status comes from merges into `next` and nothing has merged. The session
  card shows what the sessions report. That is correct, and it will look
  empty; this list is the fuller picture until work merges.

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
