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
