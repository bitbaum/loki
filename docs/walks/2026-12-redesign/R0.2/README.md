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
