# Addendum 2 (tech lead, 3 Dec 22:45 Zurich). LOCAL COMMITS ONLY. Do not push, do not try any push route, do not work around the refusal. Sonnet.
Do not commit this file.

## 1. PR A amendment (on fix/sse-ticket; then merge fix/sse-ticket into fix/agent-tokens-hashed again so A2 stays on top; merge, never rebase)
- Web app uses sst_ tickets right away (already done; keep).
- Bridge accepts legacy `?token=ck_*` ONLY behind a flag that switches itself off at a HARD-CODED date: LEGACY_QUERY_TOKEN_UNTIL = 2026-12-18T00:00:00Z (14 days after the planned merge). One constant, one source of truth, a pure function `legacyQueryTokenAllowed(now)`. After that date ?token= is refused (401) with no deploy needed.
- Each legacy use increments a counter only (in-memory counter exposed on /healthz as e.g. legacyQueryTokenUses, plus a periodic count-only log line). NEVER log the token or the URL.
- Comment in code + PR body: "Remove the ?token= fallback when legacy uses reach 0 or on 2026-12-18, whichever comes first."
- Tests: before the date ?token=ck_ (valid) is accepted and the counter goes up; after the date it is refused; the counter/log never contains the token; ?ticket= and Bearer unaffected.
- Note for the report: Caddy access-log redaction (global log filter + (access_log) snippet) replaces `token` but NOT `ticket`. Do NOT edit Caddy (owner decision); just state that `ticket` should be added to the redaction list. The driver also found one runner request `/sse?token=ck_…&client=runner&channel=cloud` logged UNREDACTED at 2026-12-03T20:35Z after the 19:59Z redaction reload, so the runner should move to the Bearer header too (see 2).

## 2. Desktop / runner update using the Bearer header (or tickets)
Your fix/sse-ticket already has "chore(desktop): release 0.8.72 so the runner sends its token in a header". Move the desktop change + version bump into its OWN branch fix/desktop-sse-ticket off origin/main (keep PR A web+bridge only; PR A must still pass with the legacy flag on), unless separating breaks something - then say why. Find every client that opens /sse: desktop/ (Electron), the Fleet Runner (client=runner, channel=cloud), extension/ if any. Report exactly how a desktop/runner release happens (scripts, workflow, where artifacts go, auto-update, signing/notarization, whether it needs anything from G such as a signing key, store upload or a tag push) - read only, do not release.

## 3. Fix #1781 verify failure (PR #1781, branch fix/terminal-page-ux, head 0056370e)
forge/verify failed 2026-12-02T23:18Z: "verify failed on merge 5255bf25bce1: terminal-page-browser,failed: terminal-page-browser.ts". The branch is checked out in a dead lane's worktree (/home/ubuntu/.loki/worktrees/loki-2843b2bb/...), so do NOT touch that worktree; create local branch fix/terminal-page-ux-verify at 0056370e here, `git merge origin/main` (no rebase), reproduce the terminal-page-browser test (find it in scripts/test or wherever; it may need Chromium - if the sandbox can't run it, say so and use the test's own assertions plus the code to find the root cause). Fix the root cause, not the test. Commit locally. It will later be pushed as a fast-forward of fix/terminal-page-ux (HEAD:refs/heads/fix/terminal-page-ux), so keep 0056370e as an ancestor.

## Rules
Heavy steps (tsc, vitest, verify, browser) inside the mkdir lock with >=3G available; vitest --maxWorkers=2; one heavy step at a time; never print tokens; no /home/ubuntu/dev edits (and no more writes to the shared .git/info/exclude); no Caddy, no migration 0141.

## Report (then stop)
Per branch: name, commit SHAs, test results. The exact list of branches to push and the push refspec for each. Desktop release path + anything needing G. Anything blocked.
