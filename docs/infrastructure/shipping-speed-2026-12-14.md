# How long a change takes to reach the site — measured, 14 Dec 2026

Every number here is a difference between two timestamps that GitHub or the forge
wrote down. Reproduce any row with `npx tsx scripts/ci/pipeline-timeline.ts <pull request> --live-at=<time the live site first served the new build>`.
Nothing is estimated; a stage with no record reads `n/a`.

## The five releases, in order

| | #1808 | #1810 | #1811 | #1812 | #1813 |
|---|---|---|---|---|---|
| Check, start to pass | 14 min 52 s | 8 min 50 s | 5 min 2 s | 4 min 45 s | 16 min 30 s |
| Passed to merged | 4 min 9 s | 11 s | 10 s | 2 min | 10 s |
| **Opened to merged** | **19 min 29 s** | **9 min 27 s** | **5 min 38 s** | **7 min 15 s** | **17 min 5 s** |
| Build on GitHub | 3 min 13 s | 1 min 47 s | 1 min 38 s | 2 min 3 s | 1 min 41 s |
| Build published to live | 3 min 11 s | 4 min 11 s | 4 min 56 s | 20 min 44 s | 1 min 31 s |
| **Merged to live** | **11 min 1 s** | **5 min 55 s** | **6 min 29 s** | **22 min 39 s** | **3 min 9 s** |

## What changed between them, and what each change did

- **#1808 → #1810.** The duplicate check on the laptop stopped running beside GitHub's
  (it was 22 min 55 s of work whose result nothing read). The merge bridge and the deploy
  are started by GitHub's own notification instead of waiting for a timer: the wait after
  the check passed fell from 4 min 9 s to 11 s. The build starts at the merge, beside CI on
  main, instead of after it.
- **#1810 → #1811.** The unit tests were 280 s of one machine's check; they now run as three
  shards on three machines (180, 209 and 235 s at the same time), and a small gate job
  writes the verdict. The check fell from 8 min 50 s to 5 min 2 s.
- **#1811 → #1812.** No faster, and the worst number of the day. See below.
- **#1813.** Merged to live in 3 min 9 s with the deploy lock fixed. Its check took 16 min 30 s
  because one step, installing Chromium, ran 12 min 31 s: the GitHub runner's package mirror
  was slow serving font packages. The same step was quick on the unit machines.

## What went wrong on #1812, and what it showed

The build was published about 2 minutes after the merge, as intended. The deploy then waited
**18 minutes** for a lock before doing anything (its log has no line for that stretch, which
is itself a fault), and once it ran it was fast: the app box downloaded and unpacked the
build in 20 s, where the laptop's ~1 MB/s line had needed about 2 min 46 s on #1811.

The lock existed so two deploys of the same commit never ran at once. It was held as an open
file that every child process inherited, so any process left running after a deploy finished
kept it held; #1811's deploy had already waited 12 minutes for the same reason. Fixed in
forge-ops #59: the script now runs under `flock -o`, so only the lock process holds it, and a
waiting deploy prints who holds it. I could not recover which process held it on #1812; the
next occurrence will name it.

## What is still slow, and why

- **The check, ~5 min.** Most of it is installing, then the rest of the verification on one
  machine (315 s in #1811). It runs on GitHub's free machines; making it shorter means
  splitting more of it, not buying more.
- **Build published to live, ~4 min when nothing is waiting.** Before the box fetched the
  build itself, 2 min 46 s of it was the laptop's download. What remains is the clone, the
  schema step, and the post-deploy checks that the deploy script runs on the box.
- **A pull request still waits for its check once.** That is the one wait that is the point.

## Across many changes

Median time from opening a loki pull request to merging it, from GitHub's `created_at` and
`merged_at`:

| Period | Pull requests | Median |
|---|---|---|
| 1–14 Nov, before the flag | 201 | 19 min |
| 17 Nov – 13 Dec, without Actions | 44 | 8 h 58 min |
| 14 Dec from 18:15 UTC, event-driven | 4 | 17 min |

The last row is four changes in one evening. It says the path works, not what it will average.

## Where the old problem came from

GitHub had flagged the organisation in November, and Actions stopped for every repository.
Everything was then built and checked on the laptop and a small server, which is why one
change took hours. Actions was switched back on for loki on 14 Dec, and GitHub now does the
check and the build; the forge only merges and ships. GitHub's own minutes are free for a
public repository.

To keep it from recurring, `scripts/test/actions-promises.ts` fails when a workflow lacks a
timeout or a concurrency group, and `scripts/ci/actions-run-guard.sh` (hourly, on the laptop)
warns at 300 and at 400 runs that did work in a day, and names the busiest repositories. Since
23 Dec it changes no setting: it used to switch Actions off for the whole organisation.
