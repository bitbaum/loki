# R4 — must-keep-working tests

State: **partly**. Every row of PRD 5.1 has a test of its rule. Four rows do
not yet have the test the PRD names, because that test needs the app running
with a database, and it is written down which.

## Row by row

| Row in 5.1 | What is tested today | Test | What the PRD's own test still needs |
|---|---|---|---|
| `/p/[slug]/[[...path]]` previews | The route on real requests, database and disk as a map: a stranger, a person with the code, a guessed path | `previews-route`, `previews` | nothing |
| `/w/[token]`, `/feedback/[id]/watch-fix` | Who may watch, and that the route checks it | `watch-shared-access`, `project-watch`, `watch-pinned-run` | a fixture token against a running app (200, and the polite page when expired) |
| `/a/[token]`, `/f/[token]`, `/claim-feedback` | The tokens: made, read, refused when wrong or old | `action-link`, `feedback-claim-token` | the three pages rendered for valid, done and expired |
| `/share/project/[token]`, `/share/task/[token]` | What a shared view may show | `project-share-visibility` | valid and revoked against a running app |
| `/invite/*`, `/verify-email/*`, `/reset-password/*`, `/waitlist/confirm`, `/waitlist/leave` | The invite rule on every path that makes an account; the waitlist's promises; who may get a reset link; an invite token does not leak | `signup-invites`, `signup-invites-db`, `waitlist`, `reset-eligibility`, `invite-token-leak` | nothing for the rules; the pages are in the address list |
| `/projects/go/[name]`, `/studio/left`, `/studio/return`, `/studio-private` | Each hop called: it sends a person on, to the studio's address only, also when asked to go elsewhere | `must-keep-working-flows` (new) | nothing |
| `/.well-known/oauth-protected-resource`, `/api/mcp` | The discovery document names `/api/mcp`, who issues the credential and the scopes; the server's rules | `must-keep-working-flows` (new), `mcp-server` | nothing |
| `rss.xml`, `thoughts/rss.xml` | Well-formed, nothing unescaped, the newest essay first, every essay listed; the second address is the first | `must-keep-working-flows` (new) | nothing |
| `widget.js` and the widget API | Installed on fixture pages in a browser; the launcher never sits on the page's own controls | `widget-embed-browser`, `widget-host-avoid-browser`, `widget-panel-fit-browser` and the other `widget-*` tests | nothing |
| The crons | The list equals a checked snapshot (28 today; the PRD says 29, see below); every handler checks the cron secret first | `must-keep-working`, `cron-schedule-coverage` | nothing |
| OrangeCat payment webhook | The signature both sides agree on; a renewal | `orangecat-webhooks`, `pass-renewal` | an idempotent replay against a database |
| The API handlers | The route list equals a checked snapshot (521 routes); every API route declares how it checks who calls | `must-keep-working`, `api-route-auth` | nothing |

## Findings

- **28 crons, not 29.** The PRD counts 29. The repository at `67eb32ef` has 28
  folders under `src/app/api/crons` with a route. Nothing was removed by this
  build; the snapshot pins the 28 that exist.
- The four tests still owed all need the same thing: the app started against
  a scratch database with fixture tokens. `scripts/prd-fixture-accounts.ts`
  makes the accounts; the tokens and the run are not written yet. They belong
  with R18's walk, which starts the app anyway.
