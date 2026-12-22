# R12.1a and R9.2: every AI tool session, tracked

Added in PRD 5.14 (6.5.1 point 5; G, 11 Dec 2026, 10:41). Built 13 Dec.

## What is there

- **The census** (`src/lib/agents/session-census.ts`, pure): one list of
  every AI tool session on a machine, whoever started it.
  - Claude's own list, `claude agents --json`. The parser was written
    against what Claude Code 2.1.332 printed on the laptop on 13 Dec: a list
    of entries with `id`, `sessionId`, `name`, `cwd`, `kind`, `state`,
    `startedAt`, and sometimes `pid` and `status`. "blocked" reads as
    waiting for the person, "working" or "busy" as working; a word it does
    not know is "unknown", never a guess. The real output parsed to three
    sessions with those states.
  - The running processes of every AI tool. Codex has `codex agents` only
    as a screen, and Grok's `active_sessions.json` was empty when read, so
    there is no real output to write a parser against: for those tools a
    session is its process and its folder, state "not reported".
  - Each session's worktree: the top folder of its checkout
    (`git rev-parse --show-toplevel`, asked once per folder).
- **Gathered on the machine** (`desktop/src/main/session-census.ts`) at most
  once a minute, with a time limit on each command; a command that fails
  gives no list for that tool and never an error in the heartbeat.
- **Bounded on the server** (`sanitizeCensus`: 100 sessions, typed fields),
  stored in the machine's reading that already exists. No migration.
- **Shown**: a machine's card has "All AI tool sessions" with the count by
  AI tool, when it was read, and each session's name, AI tool, state and
  folder. A machine that is off shows none: what it last said is not now.
- **One writer per worktree, as a rule**: `worktreeHolder` says which
  session already works in a folder, `holderSentence` what the second one
  is told. Folders that two sessions share today are a finding on the
  machine ("2 sessions are working in … at once…"). The warning counts only
  sessions the tool reports as working: waiting, idle, and "State not
  reported" do not count, even when a pid is present (live check, 22 Dec
  2026).

## Not built

- Refusing the second session when it is started (the rule is not yet asked
  at launch).
- (Built since: the session index every screen reads merges the census,
  and the Terminal's session list shows the sessions started outside Loki;
  see `../R10/README.md`.)
- Cleaning up hung processes of ended sessions. Not built on purpose, yet:
  Claude's own list gave a process id for one of three sessions, and a
  background session leaves processes with no parent by design, so "an AI
  tool process that no listed session accounts for" cannot be told from a
  healthy one from here. Stopping the wrong one ends someone's work. It
  needs a look at a real machine with sessions in every state first.
- Opening in Loki a session that was started outside it.

## Not seen on a real machine

The gathering code has not run inside Loki Desktop: that needs a new build
on a machine. What ran here: the parser on the laptop's real output, and
the card in a browser with fixture sessions (`../R12/machine-open-*.png`).

Tests: `session-census`, `machines-status-browser`.
