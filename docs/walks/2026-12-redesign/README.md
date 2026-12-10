# Redesign build, 2026-12: where every item stands

Written by the first build session (branch
`fc/3e3e35b2-cb55-4135-a2ed-06f4602bfb19`, from `main` at `67eb32ef`) on
2026-12-10. **Nothing here is merged, released or live.** The session could
not push (the remote is frozen), so no item can be Verified in the PRD's
sense: that needs a merged change with passing checks on that commit.

"Rules, tested" means the decision is written as a function with tests and
nothing in the running app calls it yet. Each item's folder says what is
missing.

## Phase 0

| Item | State | Evidence |
|---|---|---|
| R0.0 Release model | Done in the repo; forge settings not checked | `R0.0/` |
| R0.4 Containment check | Done; passed in this session | `R0.4/` |
| R22 Baseline and budgets | **Not measured** | `R22/` |
| R0.1 Session-start gate | Read; the swap figure is the sandbox's, not the host's | `R0.1/` |
| R0.5 Watchdog | Rules, tested. Nothing resumes a session yet | `R0.5/` |
| R0.6 Capacity self-help | Rules, tested. Nothing cleans or moves yet | `R0.6/` |
| R0.1a Capacity cleanup | Not done (Platform's) | `R0.1a/` |
| R0.2 Sync next with main | Not done (cannot push) | `R0.2/` |
| R0.3 Switching repair | Not done (branch cannot be fetched) | `R0.3/` |

## Phase 1

| Item | State | Evidence |
|---|---|---|
| R1 Status module | Not started | |
| R1.1 Flag registry | Built and enforced by a test; Business does not show it yet | `R1.1/` |
| R2 Navigation, redirects, phone parity | Built in part; the list of what waits is in the folder | `R2/` |
| R3 Wording pass | **Not done**; a ratchet test pins what is left | `R3/` |
| R3.1 Languages | Not started | |
| R4 Must-keep-working tests | Not started | |
| R4.1 Test accounts | Not started | |
| R5 PRD page, read-only | Built; walked as components, not in the signed-in app | `R5/` |
| R5.1 to R5.5 | Not started (suggestions this build raises: `R5.5/`) | `R5.5/` |
| R6 Home-screen web app | Built in part; no install walk | `R6/` |
| R21 Context packet | Assembler, tested. Dispatch does not use it yet | `R21/` |

## Phase 2

| Item | State | Evidence |
|---|---|---|
| R12.1 Machine telemetry and care | Suggestions as rules, tested. No telemetry, no screen | `R12.1/` |
| R12.3 Auto mode router | The choice, tested. Nothing calls it | `R12.3/` |
| R7 to R11, R12, R12.2, R12.4, R9.1, R13 to R16.2 | Not started | |

## Phases 3 and 4

R17, R17.1, R17.2, R23, R24, R18, R18.5, R19, R19.5, R20: not started. No
release was attempted.
