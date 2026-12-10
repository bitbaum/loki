# R0.5 — the watchdog

Two parts. The first is built and wired into the runner. The second is still
rules only.

## Part 1: a frozen session is noticed, stopped and can be resumed (built, wired)

### What happened on 10 Dec

The first build session ran in a box on Loki Cloud. At about 17:56 it ran a
typecheck with a 4 GB heap. Every box and the runner share one memory group
with a soft limit (5 GiB) below its hard one (6 GiB). The box's memory grew to
7.5 GB, the group sat at the soft limit, and the kernel slowed everything in
it down instead of stopping the box. Nothing printed after 17:56. `podman ps`,
`runsc ps` and `runsc kill` never answered. Loki kept the tab open, so a
refresh attached to the same frozen box. It was stopped by hand; no work was
lost.

Three things in Loki made that silent:

1. Nothing looked at a box that prints nothing. Quiet and frozen read the same.
2. The count of boxes asked `podman ps`, which hung on the one frozen box and
   so said nothing about any of them. With no count, nothing new could start
   and nothing was cleaned up.
3. No box had a limit of its own, so one heavy step could take the memory of
   every other session.

### What is built

| Piece | Where |
|---|---|
| The rules: when a box is frozen, over its memory, or the largest on a machine that is out | `src/lib/agent-execution/box-watch.ts` |
| The reader and the hand: the process table, each box's memory, the memory group, one lookup per box; kills by process id | `desktop/src/main/box-watch.ts` |
| Started with the runner on Loki Cloud | `scripts/box-runner.ts` |
| The count of boxes uses one lookup per box, never `podman ps` | `desktop/src/main/lane-census.ts` |
| The stop and its reason travel with the heartbeat | `src/lib/machine-info.ts`, `src/lib/session-index.ts` |
| The Terminal says why, above Resume | `TerminalSessionMiss`, `TerminalSessionList` |

The rules, every 15 seconds:

- **Not answering.** The box has processes, its own lookup has not answered
  for 3 minutes, and its screen printed nothing in that time. Stopped.
- **Over its memory.** The box holds more than one box may (4.5 GB,
  `LOKI_BOX_MEMORY_MAX`) for 30 seconds. Stopped. A typecheck with the 3 GB
  heap the lane rules ask for fits; the 4 GB one of 10 Dec does not.
- **Machine out of memory.** The runner's memory group holds 90% of its limit
  in memory it cannot give back, and its tasks spend 30% of the time waiting
  for memory, for a minute. The largest box is stopped, one a minute.

A stopped box has its processes killed by process id (no command is started
for that: on a machine out of memory a new process may never run), its session
is ended like a closed tab, the next heartbeat drops it from the open tabs,
and Resume starts a fresh box in the same folder on the same conversation.

`LOKI_BOX_WATCHDOG=log` only says what it would stop; `off` stops the watch.
The default acts.

### Evidence

- `scripts/test/box-watch.ts`, 20 checks, with 10 Dec as the first fixture:
  stopped after 3 minutes, its neighbour left alone; one frozen box no longer
  blocks the count.
- `scripts/test/box-stopped-browser.ts`: the Terminal screen in a browser.
  Pictures: `stopped-390-dark.png`, `stopped-390-light.png`,
  `stopped-1280-dark.png` (fixture data, the real components and stylesheet).
- A rehearsal on g-latitudee7470 with real processes, 10 Dec about 20:00: two
  processes started with the same arguments a box's monitor and sandbox have,
  and a stand-in `podman` on the path.
  - Stand-in answers, box holds 120 MB, limit set to 50 MB:
    `+30s [box-watch] stopped fc-ws-…-sim001: over-memory (0.1 GB held, one box may hold 0.0 GB); 2 processes killed`
  - Stand-in never answers:
    `+191s [box-watch] stopped fc-ws-…-sim001: not-answering (no answer for 181 s, no output for its whole life); 2 processes killed`
  Both processes were gone afterwards in both runs.

### Not proven, and what would prove it

- **It has not run against a real box.** This laptop has no podman and no
  gVisor. Two things rest on reading, not on a run: that a box's monitor
  carries its name and id in its arguments the way the rehearsal assumed, and
  that the memory reading (the processes' share, or the sandbox's memory file)
  matches what the box really holds. The proof is one box on Loki Cloud with
  `LOKI_BOX_WATCHDOG=log` for a day, then a box that is made to freeze on
  purpose. That is a change to the live runner, which is G's (PRD 0A.1).
- **The limit per box is enforced by the runner, not by the kernel.** The
  runner looks every 15 seconds. A step that takes all memory faster than that
  still reaches the group's limit first. A kernel limit per box needs a change
  on the server (below).
- The third rule's two numbers (90%, 30%) are a judgement, not a measurement.

### What I would change on the server (G's and Platform's; nothing here does it)

1. **Remove the soft limit on the runner's memory group** (`MemoryHigh` below
   `MemoryMax`). It is what turned "out of memory, one process stopped" into
   "everything frozen for an hour". `sealed-builds-ctl.sh memory-set` already
   sets a ceiling with no soft limit below it and says why; the 5 GiB soft
   limit that was live on 10 Dec contradicts the script.
2. **Give each box its own memory group** with a hard limit, so the kernel
   stops the one box. Under gVisor the boxes are started with their memory
   accounting switched off, so this is a change to how the runner's unit
   delegates memory groups, and it needs a test on the box.

### A disagreement, recorded

The lane reaper that already exists (`LOKI_LANE_REAPER`) defaults to "log":
it says what it would close and closes nothing. I made the watchdog act by
default instead. The reaper's caution is right for tidying; it is wrong for a
failure whose whole cost is that nobody is told. Stopping a box loses no work,
and the stop is shown with its reason and a Resume next to it. If a day of
logs shows false stops, `LOKI_BOX_WATCHDOG=log` turns it down without a
release.

## Part 2: a handed-over PRD resumes by itself (rules only, as before)

Built by the first session: the decision (`src/lib/prd-build/watchdog.ts`)
and its tests (`scripts/test/prd-watchdog.ts`): what happened to a session
(stopped, crashed, idle, stuck) and what to do (resume on the same AI tool and
machine with 1, 5, 15 minute waits, three times in six hours; then the first
usable choice auto mode offers; another machine when the runner is gone; one
message and a timed retry when nothing can continue).

| PRD test | Covered by |
|---|---|
| kill the agent: it resumes | decision test (`stopped` → `resume`) |
| kill the runner: the work moves | decision test (`crashed` → `switch`, another machine) |
| quiet for 10 minutes: it resumes | decision test (`idle` → `resume`) |
| three failures: the switch follows 7.10, never onto one that is out | decision test |
| all tools out: one message, then a timed retry | decision test |

**Not built: the part that acts.** Nothing calls it. After Part 1 a frozen
session is stopped and shown, and a person presses Resume; Loki does not yet
press it. Wiring it needs a run marked as a PRD build, a place to keep the
resume count (a column or a row: a migration, additive), and a real session to
kill. The reaper (`/api/crons/reap-stale-runs`) still closes a quiet run after
30 minutes, for PRD builds too.
