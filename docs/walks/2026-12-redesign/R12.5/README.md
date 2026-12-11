# R12.5, R12.6 — Shared compute

State: **rules only**. The decisions are built and tested as rules: who may
use whose machine, which machine a job goes to, what happens when the
machine's owner comes back, and what it costs. Nothing runs a job on another
person's machine, and no screen offers it. That needs the locked environment
(`../R12.9`), a place to store rules, consents and hours (a migration, G's
yes), and two real machines.

## Built (rules)

- **The five sharing modes** (`src/lib/compute/sharing.ts`, `mayStart`),
  per person and per machine:
  1. *Always open to trusted people*: the named person's job starts without
     asking; anyone else is refused.
  2. *Ask me each time*: nothing starts before a yes; no answer within the
     set time (ten minutes, a proposal) counts as no.
  3. *Open when idle*: starts while the machine is idle.
  4. *A standing allowance*: for the named people, up to their hours a day;
     past it the job waits and says how much is left.
  5. *Paid*: refused while paid sharing is not open.
  In every mode a job never starts beside the owner, and a machine that did
  not report whether its owner is there is not taken to be free.
- **The owner comes back** (`moveSharedJob`): the job steps aside at once
  and nobody is asked. It goes to another machine by the placement rule
  (`../R12.7`), never back to the one it left. A job that is cheap to start
  again starts again; a long one continues from the step it last saved. With
  no machine free it waits and continues later. A job that used secrets for
  trusted machines only does not go to a stranger's machine. The same rule
  serves a machine that went offline mid-job.
- **The line for Activity**, as the PRD words it: "Loki build moved from
  ben-laptop to cara-desktop because its owner came back. It starts again
  there."
- **Which machine**: `../R12.7`. **What it costs**: `../R12.9`, section 3
  (free and compute credit work; money is off).

Test: `compute-sharing` (each of the PRD's acceptance lines that a rule can
carry: "ask me" does not start until allowed and is refused after the
timeout; the job moves without anyone confirming; with no machine free it
waits; offline mid-job moves).

## Not built

- Running anything on a second machine: the PRD's first step (Loki's own
  builds and checks on its own idle servers before the laptop) needs
  dispatch to use the placement rule and a runner on those servers.
- The locked environment for other people's jobs, and its attack tests.
- Noticing that the owner is at the machine (keyboard, mouse, their own
  load); pausing a job within seconds; saving a long job's progress at
  steps; proving a moved job's result equals an unmoved one.
- Storage: sharing rules, consents, requests, the hours on both sides.
- The notification that asks the owner, and every screen for all of this.
- Nothing charges anyone.
