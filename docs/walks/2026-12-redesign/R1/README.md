# R1 Status module and data contract

State: built in part. The model, its reader, one endpoint and one hook exist
and are tested; one screen reads the model. The other readers have not moved.

Built:

- `src/lib/status/model.ts`: machines, their AI tools and their sessions,
  derived from the runner's heartbeat. Test `scripts/test/status-model.ts`.
- `src/lib/status/read.ts`, `GET /api/v1/status`, `src/hooks/use-status.ts`.
  Called signed in against a scratch database (answers) and signed out (401).
- Machines reads "On" from the model. A machine that reports is never shown
  Off; one that reports while its channel is down shows "On, not taking new
  work". A machine that sent no AI tool list shows "Not reported" per tool,
  where it used to show "Not installed".

One decision of mine, different from the letter of the code it replaces: the
old rule needed both the connection flag and a fresh heartbeat before calling
a machine online, because a runner whose channel is down cannot take work.
The PRD says a machine with a fresh heartbeat is never Off. Both are true, so
the model keeps them as two facts (`on`, `takesWork`) instead of one.

The "Working" window is the PRD's proposal, 10 minutes, in one constant
(`WORKING_WINDOW_MS`). It is a proposal, not a measurement.

Not done:

- The other readers still compute their own answer: `/api/control/sessions`,
  `/api/control/session-index`, `/api/providers`, `/api/control/providers`,
  `/api/builder/presence`, and the pickers. Nothing was deleted.
- Usage per AI tool ("unknown, never full") is R12.2.
- Disk and swap in the heartbeat are R12.1.

The picture `machines-390-dark-before-not-reported.png` is a fixture machine
on a scratch database, taken before the "Not reported" change.
