# In flight

`/in-flight` answers one question for any Loki user: **what have I got between
"written" and "live", and whose move is each one?** Every change sits in
exactly one of six lanes, in the order a change travels:

| Lane | Meaning | Whose move |
| --- | --- | --- |
| Only on a computer | Commits no remote has | An agent must push |
| Waiting to be checked | Open PR, check not finished (or will retry) | The robot |
| Check failed | Red check, or clashes with main | An agent must fix |
| Needs you | Draft, HOLD, review requested | The person |
| Ready to merge | Green (or the repository runs no checks) | Merge it |
| Merged, not live | The site says it runs older code than main | Deploy pending |

Above the lanes: one sentence that counts them, and **one next move**, the
insight that unblocks the most, with a button that dispatches an agent.

## Where each fact comes from

| Fact | Source | Code |
| --- | --- | --- |
| PRs, checks, mergeability, main's history | The user's own GitHub token, GraphQL, ~6 repositories per request | `lib/in-flight/github.ts` |
| Unpushed branches | The user's Fleet Runner heartbeat (`gitState`), held in memory, expires with the heartbeat | `desktop/src/main/git-state.ts`, `lib/in-flight/local-git*.ts` |
| What a site serves | `/.well-known/fleet-release.json`, else `commit` in `/api/health`, under the shared SSRF guard | `lib/in-flight/live.ts`, `feedback/served-release.ts` |
| Lanes and insights | Pure, tested on real-shaped data | `lib/in-flight/model.ts`, `scripts/test/in-flight.ts` |
| Actions | `/api/projects/[id]/dispatch` kinds `fix_main`, `fix_pr`, `rebase_pr`, `push_branch`; prompts composed on the server from a PR number or branch, never page text | `lib/project-dispatch-prompt.ts` |

## Cost

Nothing runs on a timer. A read happens when someone opens the page, is paid
from **their** GitHub token, and is reused for a minute. After that, a
returning visitor gets the last answer at once while a new read runs behind
it. Measured on 69 real repositories (one of them the account GitHub hides
PRs from, below): 12 GraphQL requests, 9.1 s cold including the REST
fallback, 2.5 s for a refresh with warm caches. Site probes are public facts,
cached by URL across users for five minutes.

## Three traps found on real data (2026-11-21)

1. **GraphQL can be blind to pull requests.** For a flagged organisation,
   `pullRequests { totalCount }` read 0 in every state while REST listed 28
   open ones. Read as truth, that is "nothing in flight". The tell is free:
   main's history full of `… (#1756)` squash merges. Only those repositories
   fall back to REST, using conditional requests (a 304 is not charged).
2. **A GitHub deployment record is not the site.** Teams that deploy outside
   GitHub Actions stop writing records while their sites stay current. Nine
   sites read "behind" (one by 1,783 commits) while serving main. A record
   further back than the history read is reported as a *gap*, never as
   "behind", and it is never placed exactly.
3. **A site can serve a commit GitHub has never seen.** A deploy built from
   a check's own merge commit reports a sha that is on no branch. That is
   reported as a gap too: whether it is behind cannot be told.

The general rule behind all three: **absence of evidence is said as a gap,
never shown as a clean lane.** The "Not visible yet" section lists every one.

## Making a site checkable

Publish what it serves, either one of:

- `/.well-known/fleet-release.json`: `{ "repo": "owner/name", "commit": "<40 hex>", "createdAt": "<ISO>" }`
- `GET /api/health` with `"commit": "<sha>"`, the sha of a commit on the default branch

## Not yet

- Repositories on GitLab or Gitea are named as unread in the gaps, not shown.
- Projects shared with the user through a membership are not included; only
  the user's own projects are.
- The REST fallback does not read mergeability, so a clash shows as a red
  check rather than as "Clashes with main".
