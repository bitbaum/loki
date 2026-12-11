# R12.3 — auto mode router

Built: the choice itself (`src/lib/auto-mode/router.ts`). For one work item it
takes every (AI tool, model, effort) on every allowed machine, removes the
ones a rule forbids (out of quota, the owner's "never" and "only with a yes"
rules, anything that bills without the yes, a context that does not fit),
scores the rest (fit for the kind of work, evidence, quota and reset time,
cost, review independence, staying put) and returns the choice, a one-line
reason, and every alternative with why it lost. No ladder of vendors exists in
it. A missing or stale quota reading is "unknown": never plenty, never full.

Tests: `scripts/test/auto-mode-router.ts`, passing. They are the PRD's list in
7.10, except the two that need more than a decision: "a tool switch mid-item
keeps the context" (R21) and "the optional question takes the recommendation
on time" (needs the phone question, not built).

**Every weight is the PRD's proposal, in one object (`AUTO_MODE`). None is
measured.** No quality evidence exists yet, so that part of every score is
neutral and says "no evidence yet".

**Not built: anything that uses it.** Nothing calls the router. Dispatch still
uses the tool-level order in `src/lib/provider-switch.ts`. The readings it
needs (per-model subscription quota, R12.2) are not collected, and the record
of a choice has nowhere to be stored (the run row has no model, effort or
reason column; that is the D11 migration).
