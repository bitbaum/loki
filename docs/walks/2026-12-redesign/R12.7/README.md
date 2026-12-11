# R12.7 — Machine profile and software for placement

State: **started**. The decision (which machine gets a job, and why) is built
and tested as a rule. A machine now reports the software a job can need, and
its card shows it with the time it was read. Dispatch does not use the
decision yet: a session still starts on the machine its project is set to.

## Built

- **What each kind of job needs**, in one file (`src/config/job-needs.ts`):
  free memory, free disk, the smallest machine it may go to, the tools it
  needs, a GPU or not, secrets or not, long-running or not. Every number is a
  proposal to be corrected by measurement, as the PRD says. Two are the same
  numbers the capacity rules already use (a heavy step's memory, the disk's
  floor).
- **The decision** (`src/lib/compute/placement.ts`, `placeJob`), the PRD's
  six steps:
  1. Drop every machine that has not reported lately, is not allowed this
     kind of job or its secrets, is in use by its owner (another person's
     machine), has no free slot, has the wrong chip or no fitting GPU, is
     below the job's size class, is short of memory or disk, is past a 7.3
     limit (disk, swap for a session on Loki Cloud, load), or lacks a tool
     where no software may be added.
  2. Own machines, then shared, then rented.
  3. Within that, the one that would finish soonest: measured power against
     load now; the cheaper on a tie.
  4. None fits: the job waits and says why, machine by machine.
  5. Every answer carries one sentence for Activity, for example: "Loki
     Cloud: 8 cores at load 1; 7.1 GB of memory free; has git, claude-code.
     Noted: disk 94% full, close to the limit. Not g-latitudee7470: its disk
     is 97% full, 17 GB free. Not nuremberg: it is too small for this job (2
     cores, 3.0 GB of memory)."
- **A missing tool comes with the job** (PRD 5.13, G 11 Dec 02:52): when the
  owner set no rule, the software is brought as a ready-made package, runs
  inside the job's locked environment and is removed afterwards; nothing is
  installed on the machine itself. The owner can instead keep it for next
  time, allow installing on the machine, or allow no added software, and
  then only machines that already have the tool count. The placement says
  which ("claude-code will be brought with the job and removed afterwards").
- **Not reported is never zero, and never "enough".** A machine that did not
  say how much memory is free, or whether a tool is installed, is dropped
  with exactly that reason. A tool the machine did not look for is "not
  reported"; only one it looked for and did not find is "not installed".
- **A size class from what the machine reports**, not its name
  (`sizeClassOf`): small under 4 cores or 8 GB, large from 8 cores and 12 GB.
  A proposal.
- **The software on a machine** (`src/lib/machines/software.ts`; the runner
  reads it in `desktop/src/main/machine-info.ts`): git, Node, pnpm, Python,
  Docker, Podman, a headless browser, Ollama. Each with its version, and the
  time the machine looked. Looked up at most every half hour. It travels in
  the heartbeat's existing field, so no migration.
- **On the machine's card** (opened): a "Software" line with what is
  installed, what was looked for and not found, the time of the reading, and
  the rule for what is missing ("Loki installs nothing on this machine").
  A machine whose Loki Desktop is older says "Not reported yet". Pictures:
  `../R12/machine-open-*.png`.
- **The machine as placement reads it** (`src/lib/compute/profile.ts`), from
  the one status model: its AI tools count as software under their own ids,
  so "a session with Codex" is not placed where Codex is not signed in.

Tests: `compute-placement` (each of the PRD's acceptance lines for routing
and for software, and its example of 11 Dec 02:00), `machine-software` (the
heartbeat, the status model and a placement, end to end),
`machines-status-browser`.

## Where the PRD's example and its own limits disagree

The example of 11 Dec 02:00 chose Falkenstein with its disk at 95.0% and its
swap at about 64%, "noted as close to the limits". Section 7.3's limits, which
the same paragraph says to apply, stop a heavy step at 95% disk and a new
session on Loki Cloud at 60% swap. The rule is followed: with those readings
the session waits and says why for all three machines (tested). Just under
the limits it is chosen and the closeness is noted. This is suggestion 19 on
the PRD page.

## Not built

- **Dispatch using the decision**, and its sentence in Activity. Until then
  nothing is shown as placed by it.
- **The owner's rules per machine**: what software may be added (brought
  with the job, kept, installed on the machine, none), which kinds of job,
  secrets or not, who may use it. They need a place to be stored (a
  migration, G's yes).
- **Bringing software with a job.** No runner can carry a ready-made package
  to a machine yet. Until one can, today's machines are read as "no software
  may be added", and the card says "Loki installs nothing on this machine".
- **The rest of the profile**: processor model, chip type, disk kind and
  speed, network speed, temperature, battery level, whether the owner is at
  the machine, cost, history and reliability, the benchmark (the power
  score). Each is "not reported" to placement today.
- **The software list on Loki Cloud's runner** reads the same way once that
  runner is updated; not run on a real machine yet.
- The later steps the PRD lists (a computer in the cloud, prepared
  environments, prediction, splitting work, storage in the network): listed
  in the PRD, none built, none shown.
