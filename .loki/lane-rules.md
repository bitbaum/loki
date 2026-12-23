# Lane rules for this repository

Standing rules for every agent session (lane) that works in this repository on
the box. Loki points each new lane at this file, so a task prompt carries the
task and nothing else. Read it once, before the first command.

## One heavy step at a time

The box also serves the live sites. A typecheck, a lint run, a build or a full
test run is a heavy step, and only one runs on the box at a time.

- Run every heavy step through the lock:
  `scripts/heavy-step.sh "<what>" -- <command>`
  It waits its turn, records who holds the lock (tab, pid, time, what), keeps a
  heartbeat while the command runs, and releases the lock when it ends.
- A commit is not a heavy step and never waits for the lock: commit as soon
  as a piece of work stands, in small logical commits, and push when the task
  says so. Work that is only in your folder is lost if the session ends.
- While you wait for the lock, or hold it, Loki keeps your session open: the
  script records that you are waiting, and Loki does not close a session that
  is at the lock or has uncommitted or unpushed work.
- A command you started that is still running (a verify in the background)
  also keeps your session open, for up to six hours. Loki sees it by itself;
  there is nothing to do.
- Never take or remove `~/.loki/heavy-step.lock` by hand. If the lock looks
  stuck, `cat ~/.loki/heavy-step.lock/owner` says who holds it; the script takes
  over a lock whose holder is gone.
- `tsc` and `lint` one after the other, never side by side. Tests with low
  concurrency (`TEST_UNIT_PARALLEL=2`).
- No dev server unless the task cannot be done without one; stop it when done.
- Run targeted tests while you work and the full `pnpm run verify` once, at
  the end.

## Memory

- The typecheck of this repository needs about 3 GB of heap:
  `NODE_OPTIONS=--max-old-space-size=3072`. With 1536 it runs out and dies.
- `scripts/heavy-step.sh` waits until the box has 1.5 GB free before it starts
  the command. Do not work around that wait.
- Do not run the production build (`next build`) in a session. Push the branch
  and let the checks build it. On 23 Dec 2026 one took its whole session down.
- `free -m` inside a session shows only what the session itself holds, not the
  limit it shares with others. Loki knows the limit: near it, it writes a line
  that starts with `[Loki]` into the command's output, and at it, it stops the
  command, not the session. Do not start the same command again unchanged.
- Delete your own build output (`.next`, `dist`, coverage) before you finish.
  Disk is tight.

## Git

- Work on your lane's branch. Never commit to `main`.
- When your local branch is not the name you will push (another folder holds
  that name), say where it ships, once:
  `git config branch.$(git branch --show-current).remote origin` and
  `git config branch.$(git branch --show-current).merge refs/heads/<remote-branch>`.
  If your session dies, Loki pushes your work to that branch and not to a
  second one named after the local branch.
- To catch up with `main`: `git fetch origin && git merge origin/main`. Never
  rebase a branch that has been pushed.
- Never force-push. Never `git push --no-verify`. If the pre-push hook is
  wrong for your change, fix the hook or use its audited override
  (`LOKI_PREPUSH_OVERRIDE="<why>" git push`), which records who skipped what
  and why. CI is the gate either way.
- Never merge your own pull request. Open it, turn on auto-merge where the
  task says so, and report its number.
- Do not edit the shared checkout under `/home/ubuntu/dev`, and do not change
  its branch. Your lane's folder is the worktree you were started in.

## The model you run on

Loki starts each session on its model (`claude --model …`), shown on the
session's tab. Do not type `/model` to change it: that rewrites the default
for every other session on the box.

## Out of bounds

- `/opt`, Caddy, TLS, production databases, service restarts, secrets.
- Other repositories, unless the task names them.
