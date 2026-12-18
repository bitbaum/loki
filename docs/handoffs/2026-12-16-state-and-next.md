# Loki: what is live, what is waiting, what comes next (2026-12-16)

A snapshot for any agent or person who picks Loki up next. Everything here was
read from GitHub, the live site and Loki's own run records on 2026-12-16
between 19:00 and 22:00 UTC. It goes stale: check before relying on a line,
and correct this file instead of writing a second one.

The owner's direction that day, in short: nothing is abandoned silently;
products develop together; machine identity comes before sharing; and the link
that matters most between products is OrangeCat and Loki (an idea gets out,
gets paid for, gets built).

Essays still owed are listed in [thoughts-series.md](../thoughts-series.md). The weekly cadence had missed four weeks by this date.

## One combined pull request (late on 2026-12-16)

The owner asked for one large pull request instead of several small ones, so
the checks run once. Branch `feat/one-plan` carries `/fund` and its essay
(first #1840), this handoff and the essay list (first #1841), R955 (a piece's
state from its item's evidence) and R941 (the list of work nobody touched).
#1840 and #1841 were closed in its favour. Its cost: one failing part holds
all of it, it carries a database migration (one additive table), and it is
more to read. Each part is its own commit so it can be split again.

## Live

- Production served `a123bfed` (the tip of `main`, deployed 05:12 UTC).
  Nothing merged was waiting for a deploy.

## Waiting: open pull requests

Corrected 2026-12-18. Of the ten that waited on 16 Dec, seven are settled:
#1838, #1804, #1799, #1839, #1822 and #1837 merged on 17 Dec, and #1840 was
closed. Still open:

| PR | What | Why it waits |
| --- | --- | --- |
| #1846 | Own domains in the four refuse guards; every auth header redacted (draft) | Merge conflicts with `main` |
| #1764 | "In flight": every change between written and live (21 Nov) | Merge conflicts |
| #1695 | A seat drives a granted session (12 Nov) | Merge conflicts |
| #998 | Terms and privacy as the product runs today (draft, 1 Oct) | The owner's decision |

## How a pull request merges and ships (since 17 Dec)

The 16 Dec version of this section ("Why a green pull request does not
merge") described the forge as the only merge and deploy path, with its
`heavy` job on the owner's laptop. That stopped being true on 17 Dec, the
owner's decision: **GitHub is primary, the Gitea forge is the standby.**

- GitHub Actions checks the pull request (`ci.yml`), and the auto-merge
  sweep (`auto-merge.yml`) merges it once it is green.
- `deploy.yml` builds the release and ships it to the box itself, over SSH
  as `ubuntu` through sudo (#1847, #1848). The repository variable
  `SHIP_FROM_GITHUB=false` turns that off and hands shipping back to the
  forge.
- The Gitea mirror and its runners stay: the forge can still verify and
  deploy, and Loki reads a repository's ROADMAP, CHANGELOG and README from
  the mirror when GitHub fails. The laptop's runner still carries the
  `heavy` label, so the forge's heavy jobs still need the laptop on; nothing
  in the normal path does any more.

## Waiting: branches with no pull request

Each needs one of three answers (PRD item R941): continue, park with a reason,
or drop.

| Branch | Last commit | What it holds |
| --- | --- | --- |
| `salvage/loki-5c2c44e3-2026-12-11` | 4 Dec | Kickoff: new users kept for Loki, owner take-over, calmer Home |
| `salvage/loki-32596feb-2026-12-11` | 5 Dec | Browser tests following the new design |
| `salvage/loki-6eb159e2-2026-12-11` | 6 Dec | Terminal fixes |
| `salvage/loki-c66a7dfa-2026-12-11` | 3 Dec | An agent's changes saved after it stopped before committing |
| `salvage/loki-bec07cc2-2026-12-11` | 2 Dec | Twelve browser tests quarantined for the agent sandbox |
| `feat/continuation-v1` | 10 Dec | PRD phase 2: a successor continues the work |
| `feat/model-handoff-failover-prd` | 9 Dec | PRD phase 2: model handoff failover, first slice |
| `feat/portable-session-handoff` | 9 Dec | PRD phase 2: a checkpoint that can move |
| `feat/models-reach-and-locks` | 8 Dec | Loki knows its own plans and prices |
| `feat/own-browser-send-page` | 8 Dec | Two browsers: yours and Loki's |
| `feat/loki-internal-git` | 6 Dec | A project's code kept by Loki, no GitHub repository |
| `fix/terminal-page-ux` | 4 Dec | Terminal page |
| `feat/sites-import-a-repo-site` | 21 Nov | Import a repository-backed site |
| `draft/the-computer-is-the-bottleneck` | 15 Dec | Article draft |

`next` and `fc/3e3e35b2-…` are what is left of the December redesign batch;
#1800 was closed because its work shipped in #1805.

## Commits that were never pushed (recovered 2026-12-18)

Loki's run records named two jobs whose commits were "kept on the builder, not
pushed". Both were on the box, in `/home/ubuntu/.loki/worktrees/`, and both
are on GitHub now:

- `fc/15d6f47f-…`, commit `3d3bded4` (fleet-map single flight): its files are
  identical to `main`, so it shipped as #1838. Kept as
  `salvage/2026-12-18/3d3bded4`.
- `fc/39885430-…`, commit `95693dd0` (co-hosted public domains): landed with
  #1837 except `src/lib/models/endpoint-guard.ts`, which `main` has changed
  since. Kept as `salvage/2026-12-18/95693dd0`.

Uncommitted work in the old laptop's Loki worktrees was saved the same day as
`salvage/2026-12-18/connected-ai` and
`salvage/2026-12-18/codex-loki-{causius-resolution,checkout-intent,public-site-check,sidebar}`.
Each needs the same answer as the branches above: continue, park or drop.

Eight dispatches that day never reached an agent: the cloud builder was full
(2 of 2 sessions) or the project already had two extra sessions open.

## The Compute Continuity PRD

`docs/prd/compute-continuity/PRD.md`, version 1.0, has 55 items in 8 phases.
Eight pull requests on 15 Dec shipped a first slice of R901 to R903, R913,
R925, R930, R931, R937, R942, R948 and R952. None is verified in the PRD's own
sense. Phase 2 (R904 to R907), machine identity (R914, R915), sharing, leases
and payment (R916 to R924), and phases 7 and 8 apart from R948 are not built.

## The order agreed with the owner

1. ~~Land the fixes above and recover the two unpushed commits.~~ Done by 18 Dec.
2. Give every waiting branch its answer, then build R941 so Loki shows this
   list itself.
3. R914, then R915: a machine has its own identity, and a command can name a
   machine. A second computer on one account cannot join correctly without
   them (`docs/architecture/compute-many-machines.md`, section 2).
4. Builder capacity for someone who is not the owner: R919, or more sessions
   on Loki Cloud, and who pays.
5. PRD phase 2, from the three branches above.
6. One walk of the whole path with a real person: idea, project, build, live.

Later, and only on demand shown by step 6: R920 to R922 (grants, the sealed
guest environment, leases), then R923 and R924 (usage records, payment).

"Loki OS" is a NixOS module for the existing runner, tried first on the
owner's second laptop. It is not a second execution system and it needs R914.

The test for the next three months, in the owner's words: someone other than
him turns an idea into a deployed product with several AI agents, without him
managing the infrastructure. Nobody has been chosen yet.
