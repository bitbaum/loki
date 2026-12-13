# R1.1 — flag registry

Built: `src/config/flags.ts` lists every `LOKI_*` environment name that code
under `src/` reads: 71 names (19 switches, 45 settings, 7 secrets), each with
its owner, what happens when it is unset, what it changes and who may turn it
on. The five switches of PRD 12.3 are marked guarded, default off, owner only.
`scripts/test/flags-registry.ts` (passing) fails when code reads a name that
is not listed, and when a listed name is no longer read.

Three names are listed before any code reads them: `LOKI_COMPUTE_SALES_OPEN`,
`LOKI_MARKETPLACE_OPEN`, `LOKI_CONTEXT_PACKET`.

**Not built:** Business › Overview showing their state. That page does not
exist yet (R16); `flagState()` is ready for it and never returns a secret's
value.

Known limits, stated by the registry itself: names read only by the runner,
the desktop app or shell scripts outside `src/` are not covered;
`LOKI_PROVIDER_LOGIN` is a deployment-wide gate in code, the "for anyone but
the owner" rule is not enforced per person anywhere yet.
