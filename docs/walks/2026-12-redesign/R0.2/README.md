# R0.2 — bring `next` level with `main`

**Not done: this session cannot push or open a pull request.** `git fetch
origin` answers "Invalid username or token", and the push address of `origin`
is `no-push://github-freeze-2026-12-01-ask-G`, a deliberate freeze. Neither
was worked around.

What is true locally (last fetch of this clone, not re-read today):
`origin/next` is `1aa00f8e` and `origin/main` is 7 commits ahead of it. The
build branch starts from `main` (`67eb32ef`), so it already contains
everything on `next`. When the freeze lifts, "sync next with main" is a
fast-forward of `next` to `main`; nothing has to be written for it.

## Added 10 Dec, late evening

The freeze lifted and the build branch is pushed (draft pull request #1800
into `next`). The branch contains `main` up to `5c739d7b` (merged twice, most
recently with the PRD page's release). So when #1800 merges, `next` gets
everything on `main` with it: no separate "sync next with main" pull request
is needed, and none was opened, to spare the forge a run. `git merge-tree`
of the branch against `origin/next` reported no conflict on 10 Dec.
