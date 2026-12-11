# R0.4 Containment check at launch

Run inside the Loki terminal that hosts Session A (tab `loki~3e3e35b2`, host
`bitbaum`, Loki Cloud), 10 Dec 2026:

    npx tsx scripts/prd-containment-check.ts --out docs/walks/2026-12-redesign/R0.4/containment-2026-12-10.txt

Result: **passed**. The record is `containment-2026-12-10.txt` (names only,
every value masked).

- Precondition 1 (2.7): `DATABASE_URL`, `AUTH_SECRET` and
  `GITHUB_CLIENT_SECRET` are not in the session's environment.
- Precondition 2 (2.7): `~/.ssh` is not readable (permission denied) and
  `/opt/loki/app` is not readable. No deploy credential name is present.
- The push remote of this checkout is `no-push://github-freeze-2026-12-01-ask-G`
  and `GH_TOKEN` is rejected by GitHub, so this session cannot push, open a
  pull request or merge at all.

Not checked, said as such:

- Whether `LOKI_AGENT_ENV=allowlist` is set on the runner: the variable
  belongs to the runner's own environment, not the session's. The session's
  environment shows the effect (no app secret), not the setting.
- A stored `gh` login exists in the home folder's `gh` configuration. Its
  rights were not read and it was not used to write anything.

## What was built

- `src/lib/prd-build/containment.ts`: the check, on names only.
- `scripts/prd-containment-check.ts`: runs it in a terminal, exit 1 on failure.
- `scripts/test/prd-containment.ts`: the tests.

The launcher of a handed-over PRD (R5.2) calls the same function before it
starts a session; until R5.2 exists the script is run by hand, as above.
