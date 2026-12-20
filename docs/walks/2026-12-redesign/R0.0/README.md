# R0.0 Align the standing files

Read on 10 Dec 2026 at `67eb32ef`, from the working tree only.

## Does anything deploy from `next`?

- `.github/workflows/*.yml`: no workflow names the branch `next` in a trigger.
  `deploy.yml` runs after a green CI on `main` and is dormant until
  `DEPLOY_VIA_CI=true` and `HETZNER_SSH_KEY` exist.
- There is no `.gitea/` folder in this repository. What the live Gitea forge
  runs for `next` is configured outside this repository and was **not
  checked**: this session cannot read it.

So nothing in the repository deploys from `next`. Pull requests into `next`
are opened as drafts all the same.

## What changed

- `AGENTS.md`: the section "Release model for the 2026-12 redesign build",
  outside the generated fleet block.
- `src/lib/project-dispatch-prompt.ts`: `dispatchClosing` takes
  `{ shipping: "prd-build" }`; such a run is told to open a draft pull request
  into `next` and is not given the auto-merge sentence. Ordinary dispatches
  are unchanged. The stale comment about the fleet brief is corrected.
- Test: `scripts/test/project-dispatch-prompt.ts` (41 checks).

## Follow-up check · 20 December 2026

The item-tagged commit on both `main` and `next` is
[a232942c](https://github.com/bitbaum/loki/commit/a232942cf206d5f9659d20448f1e1f556dc3d819).
The dispatch-prompt suite was rerun from a Git archive of that exact commit
with the local installed dependencies: 41 passed, 0 failed. At the time of the
audit GitHub listed zero commit statuses and zero check runs for that SHA.
This local result is not a forge status and does not satisfy the PRD tool's
merge-commit check on its own.

The standing files and dispatch test verify the draft-to-`next` instruction.
The original walk did not verify what the live forge actually does with a
draft targeting `next`. That remains an open acceptance check.
