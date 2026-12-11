# R4 — must-keep-working tests

State: **mostly**. Every row of PRD 5.1 has a test of its rule. The link
pages now also have the test the PRD names, run against the running app on
11 Dec (below). Two things are still owed, and it is written down which.

## Row by row

| Row in 5.1 | What is tested today | Test | What the PRD's own test still needs |
|---|---|---|---|
| `/p/[slug]/[[...path]]` previews | The route on real requests, database and disk as a map: a stranger, a person with the code, a guessed path | `previews-route`, `previews` | nothing |
| `/w/[token]`, `/feedback/[id]/watch-fix` | Who may watch, and that the route checks it | `watch-shared-access`, `project-watch`, `watch-pinned-run` | **Run 11 Dec** against the running app: a wrong link lands on the front page, never an error. Still owed: a live link's walkthrough, which needs a fixture report with a live page |
| `/a/[token]`, `/f/[token]`, `/claim-feedback` | The tokens: made, read, refused when wrong or old | `action-link`, `feedback-claim-token` | **Run 11 Dec** for wrong, expired and gone (a polite page each, never sign-in). Still owed: a valid link that decides its item, and "already decided" |
| `/share/project/[token]`, `/share/task/[token]` | What a shared view may show | `project-share-visibility` | **Run 11 Dec**: a live link opens the project without signing in, and stops opening the moment it is revoked; a wrong link is "not found" |
| `/invite/*`, `/verify-email/*`, `/reset-password/*`, `/waitlist/confirm`, `/waitlist/leave` | The invite rule on every path that makes an account; the waitlist's promises; who may get a reset link; an invite token does not leak | `signup-invites`, `signup-invites-db`, `waitlist`, `reset-eligibility`, `invite-token-leak` | nothing for the rules; the pages are in the address list |
| `/projects/go/[name]`, `/studio/left`, `/studio/return`, `/studio-private` | Each hop called: it sends a person on, to the studio's address only, also when asked to go elsewhere | `must-keep-working-flows` (new) | nothing |
| `/.well-known/oauth-protected-resource`, `/api/mcp` | The discovery document names `/api/mcp`, who issues the credential and the scopes; the server's rules | `must-keep-working-flows` (new), `mcp-server` | nothing |
| `rss.xml`, `thoughts/rss.xml` | Well-formed, nothing unescaped, the newest essay first, every essay listed; the second address is the first | `must-keep-working-flows` (new) | nothing |
| `widget.js` and the widget API | Installed on fixture pages in a browser; the launcher never sits on the page's own controls | `widget-embed-browser`, `widget-host-avoid-browser`, `widget-panel-fit-browser` and the other `widget-*` tests | nothing |
| The crons | The list equals a checked snapshot (28 today; the PRD says 29, see below); every handler checks the cron secret first | `must-keep-working`, `cron-schedule-coverage` | nothing |
| OrangeCat payment webhook | The signature both sides agree on; a renewal | `orangecat-webhooks`, `pass-renewal`, `orangecat-webhook-replay-db` (new) | nothing |
| The API handlers | The route list equals a checked snapshot (521 routes); every API route declares how it checks who calls | `must-keep-working`, `api-route-auth` | nothing |

## Findings

- **28 crons, not 29.** The PRD counts 29. The repository at `67eb32ef` has 28
  folders under `src/app/api/crons` with a route. Nothing was removed by this
  build; the snapshot pins the 28 that exist.
- **The link pages against the running app** (`must-keep-working-live`, run
  11 Dec 2026, 06:39, against a dev server on the branch and a scratch
  database with the fixture people; it skips in a unit run because it needs
  a server). Ten checks, all passed:
  - `/a/[token]` and `/f/[token]`: a wrong link and an expired one say
    "This link is no longer valid"; a correctly signed link whose action or
    report is gone says "That item is gone" / "That report is gone".
  - `/claim-feedback` with a wrong link answers, without an error.
  - `/w/[token]` with a wrong link sends the person to the front page.
  - `/share/project/[token]`: wrong is "not found"; a live link opens the
    project with no sign-in; revoked, the same link is "not found" at once.
  - `/share/task/[token]`: wrong is "not found".
  - None of them answers with an error page, and none sends a person to the
    sign-in form: the link is the whole credential.
- **The payment webhook replayed against a database**
  (`orangecat-webhook-replay-db`, on a scratch database; it runs in every
  unit run that has one). The route's own handler, signed the way OrangeCat
  signs: the payment grants the pass for its days; the same payment arriving
  again, twice, is answered and changes nothing (one grant in the ledger, no
  extra days); a later payment is a renewal and adds its days to the end; a
  wrong signature is refused and changes nothing; a payment for nobody Loki
  knows is answered and grants nothing. Nothing outside the database is
  reached.
- **Still owed:** a valid `/a` and `/f` link deciding its item (and "already
  decided" on the second tap), a live `/w` walkthrough and a live shared
  task. Each needs one more fixture row; the script and the way to run the
  app are there.
