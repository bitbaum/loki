# Secrets in runner output

## Never log raw child-process errors; use redactSecrets

When git, gh or any other child process fails, Node's error message starts
with the whole command line ("Command failed: git -c … clone …"), and its
`stderr` is the child's own words. Either can carry a credential. On
2026-12-13 a failing `git clone` on the cloud builder put
`-c http.https://github.com/.extraheader=AUTHORIZATION: basic <base64 of the
token>` into the runner journal and from there into the run's failure text
(`orchestration_runs.payload`, `pending_commands.result`, `run_events.detail`),
the UI and an alert.

The rule:

- **No credential on argv or in a URL.** Git authenticates through its
  environment: `gitAuthEnv(token)` in `src/lib/git-auth-env.ts` adds the
  header as a `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_<n>` / `GIT_CONFIG_VALUE_<n>`
  entry. Never `-c http…extraheader=…`, never `https://x-access-token:TOKEN@…`.
- **Every child-process error goes through the redactor** before it is
  logged, returned as a command result, stored or shown:
  `redactedErrorText(e)` for an error, `redactSecrets(text)` for any other
  text (`src/lib/secret-redact.ts`). There is one redactor; extend it there.
- **Stores redact again.** The write helpers of every table that keeps runner,
  agent or model text pass the row through `guardSinkRow` (the tables and
  columns are `SECRET_SINK_FIELDS`). A new table that stores such text is
  added there, with a check in `scripts/test/secret-redact-sinks.ts`.
- **The box runner's console is redacted** as a whole
  (`installConsoleRedaction`, `src/lib/console-redact.ts`), as the last line
  of defense for the journal, not as a reason to skip the rules above.
- A refused token is named: the failure text says "GitHub refused the push
  token" (`src/lib/git-token-refused.ts`), and the server raises one
  `push_token_refused` alert, at most once an hour.

- **Reads redact too.** Rows stored before the write guard can still carry a
  raw git error. The getters that hand a failure to an API or the UI
  (`getCommandById`, `getRecentFailedCommands`, `getOrchestrationRunById`'s
  `payload.error`, `getBlockedReasonsForRuns`, `listRunEventsForRun`) pass it
  through the redactor on the way out.
- **Every header shape.** Besides `Authorization: basic|bearer|token X`, the
  redactor takes the header as JSON (`"Authorization":"Bearer X"`), with no
  scheme word, with other schemes (Digest, Negotiate, NTLM), URL-encoded
  (`Authorization%3A%20Basic%20X`), with an escaped newline before the value
  or wrapped onto the next line, and the other credential headers git hosts
  take (`PRIVATE-TOKEN`, `X-Api-Key`).
- A repository git cannot find is named: the failure says "Repository not
  found while cloning …" with the fix (change the GitHub address in
  Settings → Your projects, or create the repository), not "no checkout"
  (`src/lib/git-repo-missing.ts`).

`scripts/test/no-raw-child-errors.ts` fails when an `e.message`, `.stderr` or
`.stdout` in the runner's code reaches a log or a result without the
redactor; a line that only parses a child's output as data is allow-listed
there with the reason.

Redaction does not make a leaked token safe: one that was ever written to a
log or a table is rotated by the owner.
