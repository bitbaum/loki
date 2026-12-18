# One PRD, many workers: editing the plan and sharing it out

**Draft 2**, 18 December 2026. A design for discussion. Nothing here is
built yet, and nothing here is a release announcement. Draft 1 was
challenged by a second session; its review is folded in, and section 9
records what changed and why.

## In simple terms

A PRD is Loki's list of what to build for a project, one numbered item at a
time (R901, R902 …). Two things should be easy, and today only half of each
is.

**1. Changing the list.** You should see the list, judge it, and change it,
by tapping on the page or by just saying it ("add an item for renting robot
vacuums", "drop R918, we don't need it"). An AI writes the change; you see
it before it counts; one tap undoes it. A dropped item is never erased. It
stays visible as "dropped", with the reason, so nobody builds it again by
mistake and nobody wonders where it went.

**2. Sharing the work.** Many workers can build one plan at the same time:
this laptop, the new laptop, the server, a GitHub machine, later a friend's
computer. To stop two of them building the same item, an item works like a
library book:

- A worker **takes** an item. The page shows who has it ("R915, new laptop,
  Claude, since 10:40").
- While it works, it **checks in** every few minutes, without you doing
  anything.
- If it goes quiet (the laptop sleeps, the session runs out of tokens), the
  item **returns to the shelf** by itself after 15 minutes. Its half-done
  work has been saved every minute along the way, so the next worker picks up where it stopped
  instead of starting over.
- An item counts as **done** only when the proof is there: the change merged
  and its checks passed. A worker saying "done" is not proof.

**Which worker gets which item.** An idle worker asks Loki "what next?".
Loki hands it the first free item in the plan's order that this worker can
actually do: an item that needs a graphics card only goes to a machine that
has one, and an item touching private code never goes to a borrowed
computer.

**Why now, if GitHub checks everything for free?** Because the expensive part
is no longer the computer that runs the checks. It is two sessions doing
the same work twice, and work lost when a session dies. Both happened this
week. The library-book rule fixes both, whoever's computer it is. When work
leaves GitHub again (private code, robots, rented machines), the same rule
is what lets Loki spread it out.

**Nothing wasted.** Every worker costs tokens, and tokens cost money or
allowance. So the rule is: the AI is used only where judgement is needed.
Taking an item, checking in, saving work, choosing the next item and
writing accepted changes into the file are plain code on the server and
the runner, and cost no tokens at all. Work done twice, work redone after a
crash, and a session that re-reads the whole plan to find its one item are
the waste this design removes.

**What you decide:** nothing yet. The choices below are made with the reason
and the way back written next to each. Section 9 says what a second session's
review changed.

---

## Under the hood

### 1. What exists, checked in the code (18 Dec, `origin/main` 1bd52aab1)

| Piece | Where | State |
|---|---|---|
| PRD as a Markdown file in the repo, parsed into items, phases, stop points | `src/lib/prd/parse.ts`, `load.ts` | Live |
| An item's status from evidence only (not started → in progress → held → built → verified → live) | `src/lib/prd/status.ts` | Live |
| A comment rewords one item at once, as a per-account layer over the file, with Undo | `src/lib/prd/revise-item.ts`, table `prd_item_revisions` | Live |
| Start a session for one item; its words go in as written | `src/lib/prd/start.ts` | Live |
| The order items are built in; "needs G" parks an item | `src/lib/prd/handover.ts` | Live |
| Sessions name the item they work on; the page reads their handoffs | `src/lib/prd/sessions.ts` | Live |
| Builds suggest PRD changes in a file beside the plan | `src/lib/prd/suggestions.ts` | Live |
| Every machine has its own id; a command can be addressed to one machine | R914, R915; `~/.loki/machine-id`; `src/db/queries/pending-commands.ts` (`FOR UPDATE SKIP LOCKED`) | Live; the first real machine got its id on 18 Dec (runner 0.8.82) |
| The placement rule, advice only | R913 | Planned |
| Job leases: one job, one machine, heartbeat, expiry | R922, `compute-many-machines.md` §3 | Planned |

What is missing comes down to three pieces:

- **A.** Adding, dropping and reordering items, not only rewording them.
- **B.** A claim on an item that is exclusive, survives no crash, and frees itself.
- **C.** Matching a free item to a willing, able machine.

### 2. The source of truth

`PRD.md` in the repository stays the contract (ground truth #2: one source).
Everything else is a layer over it, or a fact about it:

- **Edits** are a layer until they land: rows that say "this account changed
  the plan like so". The page shows file + layer, and so does every worker:
  a session's item brief always comes from the server (file + layer), never
  from the `PRD.md` in its own checkout. Otherwise an accepted "drop R918"
  is invisible to workers until it lands, and one of them builds a dropped
  item. Until it lands, Undo is deleting a row.
- **Claims** are facts about the work, not about the plan. They live only in
  the database and are never written into `PRD.md`.
- **Status** stays computed from evidence (`status.ts`), as today. A claim
  can make an item "in progress"; only evidence makes it "built".

### 3. A. Editing the plan

Extend `prd_item_revisions` from "reword" to four kinds, not a second table:

| kind | what the row holds | shown as |
|---|---|---|
| `reword` (today) | new title and body | the new text |
| `add` | new id, title, body, phase, `after` (an item id) | a new item, marked "added, not yet in the file" |
| `drop` | reason (required) | struck through, the reason beside it, never hidden |
| `move` | new phase and `after` | in its new place |

- **New ids** are allocated by the server, past the highest id in file and
  layer together in a single transaction, including aliases and retired IDs. An
  id, once given, is never reused, including after a drop.
- **By chat**: the Loki chat gets one tool, `prd_propose(repo, slug, changes[])`.
  It returns the diff as a card with Accept / Change / Discard. Nothing is
  kept before Accept. The model never writes rows directly. That is the same
  rule as `revise-item.ts` (the answer is checked before it is kept), and it
  means a misheard voice command costs one tap, not a wrong plan.
- **Suggestions from builds** (`suggestions.ts`) get the same Accept button,
  and become `add`/`reword` rows.
- **Landing in the file**: accepted edits land by themselves, in one
  docs-only pull request per plan, at most once a day, written by the server
  from the rows (no session, no model). The rows are marked `landed_in` (the
  merge commit) once merged. This is a named exception to the one-PR rule:
  the file is the contract, so it may not lag the plan for days waiting for
  an unrelated build. It changes nothing a person did not accept, and the PR
  lists each accepted row with who accepted it and when.
- **Who may edit**: the project's owner and anyone the project lets edit
  (the same rule as today's reword). A worker session may only *suggest*.

### 4. B. Claims

One lease mechanism for two subjects, a PRD item now and a job later
(R922), so there is one expiry sweeper and one fencing rule, not two that
drift apart.

```sql
create table work_leases (
  id            uuid primary key default gen_random_uuid(),
  subject_kind  text not null,          -- 'prd_item' | 'job'
  subject_key   text not null,          -- 'bitbaum/loki:compute-continuity:R915'
  epoch         integer not null,       -- fencing number, +1 per new holder
  account_id    uuid not null references users(id),
  machine_id    text not null,          -- R914 id; bound to the runner's token
  session_id    text not null,          -- the Claude/Codex session on it
  tool          text not null,          -- 'claude' | 'codex' | …, for the page
  branch        text,                   -- where its work goes
  set_id        uuid,                   -- items taken together, one PR
  taken_at      timestamptz not null default now(),
  beat_at       timestamptz not null default now(),
  expires_at    timestamptz not null,
  released_at   timestamptz,
  release_reason text                   -- 'evidence' | 'gave-up' | 'expired' | 'owner'
);
-- the whole exclusivity rule, enforced by Postgres, not by code:
create unique index work_leases_one_holder
  on work_leases (subject_kind, subject_key) where released_at is null;
```

**Take.** `insert … on conflict do nothing returning *`. Nothing returned
means someone holds it, and the caller is told who.

**Take a set.** A session usually builds a few related items in one pull
request (the one-PR rule), so `take(subject_keys[])` is atomic: one
transaction inserts a row per item, and if any insert finds a holder the
whole take rolls back and the caller is told which item is held and by whom.
All or none: a session never holds half of what it set out to build. The
rows share the session, the branch and one `set_id`, and beat together.

**Take over an expired lease.** One statement in one transaction: close the
expired row (`released_at = now(), release_reason = 'expired'` where
`expires_at < now()`), then insert with `epoch = old.epoch + 1`. Two machines
racing for the same expired item: the unique index lets exactly one insert
succeed.

**Liveness and progress are two questions, answered separately.**

- *Liveness: is the session's process still there?* The runner knows: it
  owns the terminal the session runs in. Once a minute, while that process
  lives, the runner sends `beat(lease_id, epoch)`, which moves `expires_at`
  to now + 15 min. Only liveness renews a lease, and only its loss frees an
  item. A 5-minute compaction keeps the process alive, so it keeps the
  lease. A laptop that sleeps sends nothing; 15 minutes later the item is
  free. A beat with an old epoch is refused; that refusal tells the session
  it lost the item: it stops and says so.
- *Progress: is it doing anything?* A PostToolUse hook touches a local file,
  `~/.loki/sessions/<id>/last-tool`, with no network call per tool call. The
  runner forwards that time inside its existing beat. No tool call for 45
  minutes shows "stuck?" in amber on the page and pings the owner. It
  **never** takes the item away: taking it from a live session makes two
  writers on one branch, which is worse than one stuck session. The owner
  decides (take back, or send the session a note).

**Fencing (why the epoch).** A machine that was asleep can wake up still
believing it holds R915. Its pushes carry a trailer `Prd-Lease: R915#3` in
the commit message. The trailer does not depend on the agent remembering
it: when a lease is taken, the runner installs a `prepare-commit-msg` hook in
that lease's worktree which writes `Prd-Lease: <item>#<epoch>` (one line per
item of the set), so it is added by tooling, not by the prompt. When the server sees work for R915 with epoch 3 after
epoch 4 exists, it does not mark it as the item's work: the page shows "late
work from the new laptop, not counted", with a link. Nothing is thrown away,
and nothing stale counts.

For a **job** (`subject_kind = 'job'`) not counting is not enough, because
the harm is the side effect itself: every side-effecting endpoint (the
deploy lock, a payment call, a server created or destroyed) takes
`(lease_id, epoch)` and refuses a stale one where the effect happens.

**Continuous salvage.** On each beat, if the lease's worktree changed since
the last snapshot, the runner snapshots it (the temporary-index technique of
the 18 Dec cleanup: the worktree and its index are never touched) and
pushes the commit to `refs/loki/wip/<lease_id>`. That is a ref, not a
branch: it lists as no branch, starts no CI run, and makes no branch mess.
A machine that dies for good loses at most one beat interval of work. The
next holder's brief names the newest wip ref, and it starts from there. The
server deletes a lease's wip refs 7 days after the lease's work has merged
(release reason `evidence`), and keeps them otherwise until someone looks.

**Release.** A lease ends in one of four ways, each with a reason the page
shows:

- `evidence`: the item's PR merged (`status.ts` says built). The session
  saying "done" does not release it.
- `gave-up`: the session hands it back, with a sentence why. The sentence
  goes on the item.
- `expired`: see above.
- `owner`: George takes it back from the page. The holder's next beat is
  refused.

**Identity.** Today the runner *sends* its machine id with each request
(`machineIdOf` in `src/app/api/control/commands/route.ts`), and the server
believes it. For leases that is not enough, but one token on two machines is
legitimate today (a copied token, or a reinstall that minted a new id), so
the binding comes with a migration and a way back:

- After the release that ships this, a token is bound to the first machine
  id that uses it.
- If a second machine id uses the same token, leases are refused (commands
  still work, so nothing that runs today breaks), and the Compute page says
  "this token is used on two computers: rebind it to this one, or issue a
  new token for the other".
- A `legacy:<channel>` id (a runner that sends no id) can never hold a
  lease.

### 5. C. Matching an item to a machine

Pull, not push: an idle worker asks `next()`; Loki answers with an item, a
set of related items, or "nothing for you, because …". It works per
**account**, across all of its plans, each with a priority the owner sets
(default: the order the plans were made). Per plan, a GPU machine could
idle on plan A while plan B's only GPU item waits. Across the account it
takes plan B's item, and no push is needed. This reuses the claim path of
`pending_commands` (`for update skip locked`), so two idle workers asking at
once get two different items.

The answer is the first item, by plan priority and then `handover.ts`
order, that passes every filter, together with the free items related to it
(same phase, chained by `needs:`) that pass too, taken as one set. Each
filter produces a reason sentence when it rejects:

1. **Free**: no open lease.
2. **Not parked**: not "needs G", not dropped, not held by a stop point.
3. **Unblocked**: every item it says it needs (`after:` / `needs: R914`) is
   built.
4. **Able**: the item's needs, if it declares any (`gpu`, `browser`, `memory
   ≥ 16 GB`, `os: linux`, `secrets: box`), match the machine's heartbeat
   facts. An item declaring none fits anywhere.
5. **Allowed**: private code and anything needing secrets go only to the
   account's own machines (the grant rule of R920). A borrowed machine is
   offered only items marked `open`.
6. **Has budget**: the session's tool has fresh allowance by R904's reading,
   or no reading exists (unknown is not zero, the "capability is observed"
   rule).

Item needs go in the PRD as one optional line under the item, so a person
can read and edit them:

```markdown
- **R917** Measure what each kind of job really uses …
  _needs: R914 · gpu · private_
```

`parse.ts` reads the line; an unknown word is shown as a warning, never
silently ignored.

Who decides what runs where stays the R913 placement rule. This section
only adds "and only one at a time per item". It does not need R916's
automatic placement: a person, or a session, still says "work on my plans",
and the matching decides which items.

### 5a. Waste: the budget every piece must meet

The owner's rule (18 Dec): nothing wasted, no tokens, no runs, no work done
twice. Each mechanism above is held to a number, so the analyzer (R925) can
check it rather than trust it:

| Mechanism | Model tokens | Network and CI |
|---|---|---|
| take, beat, release, expire, sweeper | 0: SQL, run by server and runner | one row per item; the beat rides on the existing heartbeat, so no extra request |
| progress signal ("stuck?", "looping?") | 0: a local file and a counter | 0 extra: forwarded inside the beat |
| continuous salvage | 0 | one push per beat **only if** the worktree changed; a `refs/loki/wip` ref starts no CI run |
| `next()` and its reasons | 0: filters in code, sentences from templates | one request when a worker is idle |
| brief for an item | only the item's own words, its `needs:`, the newest wip ref and the plan's open edits, not the whole PRD | none |
| plan edit by chat | one small model call that returns the diff, as `revise-item.ts` does today | none until Accept |
| landing edits in the file | 0: the server writes the rows into Markdown | at most one docs-only PR per plan per day, and none on a day with no accepted edit |
| set leases | fewer sessions: related items share one session, one brief, one PR, one check, one deploy | one PR per body of work |

What it saves, by the cases this week showed: two sessions building the
same thing (the unique index makes it impossible), a session's work lost
when it died (at most a minute now), and a successor re-deriving what its
predecessor knew (it starts from the wip ref and the brief, not from the
conversation).

Defaults that follow, for every build item. They are defaults, not
commandments:

- Use code, not a model, for what code decides well (who holds what, what
  is next, whether work is late).
- Send a worker what it needs: the item, not the whole plan. If a worker
  does better work with more context, it gets more context.
- Don't poll: a worker asks when idle, the server answers once.
- R925 records, per item, the tokens and runs it cost, and the page shows
  it beside the item, so waste is seen where it happens.

**This goal serves the work, not the other way round.** Spending tokens on
an idea, a second opinion or a better design is not waste; doing the same
thing twice is. When a default here makes the result worse, the result
wins: do the better thing, say why, and change the default in this file in
the same PR. Rules go stale. Several "keep it off GitHub" rules were right
in November and wrong by 14 December. So every number in the table above
is checked against what R925 measures, and a rule the measurements no longer
support is removed rather than obeyed. (Owner, 18 Dec: "just be careful
with the rules.")

### 6. What the page shows

- Each item has one line beneath its status: **who holds it**, on which
  machine and tool, since when, last check-in ("R915 · new laptop · Claude ·
  since 10:40 · seen 1 min ago"), or **free**.
- An expiring lease shows amber from 10 minutes without a beat. Expired shows
  "returned to the shelf, work saved at …" (the wip ref, with a link).
- A live session with no tool call for 45 minutes shows "stuck?", with Take
  back and Send a note.
- A **Workers** strip above the plan: each machine working on this PRD, its
  item, and idle ones with the reason they got nothing ("no free item fits:
  R917 needs a GPU").
- The edit card (section 3) for chat and suggestions. Dropped items are
  struck through, never hidden.
- Everything works at 390 px: one column, the holder line wraps under the
  title.

### 7. Failure cases

| What happens | What the design does |
|---|---|
| Two sessions start the same item | The unique index lets one take it; the other is told who has it and gets the next item |
| Laptop sleeps mid-item | 15 min later the lease expires; the newest wip snapshot is at most a minute old; the next holder starts from it |
| Laptop dies for good | Same: at most one beat interval of work is lost |
| Session alive but idle | It keeps its lease (liveness); "stuck?" after 45 min without a tool call; the owner decides |
| Session alive but looping (the same failing command again and again) | The 45-minute signal misses this, because a loop does call tools. Follow-up under leases: the runner counts identical consecutive tool calls (same command, same exit) and flags "looping?" at about 10; the owner decides |
| Agent forgets the lease trailer | It can't: the worktree's commit hook writes it |
| Stale holder of a job tries to deploy | The deploy lock checks `(lease_id, epoch)` and refuses |
| One token on two machines | Leases are refused for that token, commands keep working; the Compute page offers rebind or a new token |
| Laptop wakes after someone else took over | Its beat is refused (old epoch); it stops; its later pushes are shown as "late work, not counted" |
| Session says "done" but the PR is red | Lease stays; status stays in progress; the claim is shown beside it as not counted (as today) |
| Two people add items at once | The server allocates ids; no collision |
| Voice command misheard ("drop R915" for "drop R951") | Nothing is kept before Accept; the card names the item's title |
| Server down | No new claims; running sessions keep working. The sweeper expires a lease only if `beat_at < now − 15 min` **and** the server process has been up for at least 15 minutes (its own start time), so a crash or restart can never expire a lease whose beats it simply did not receive. Nothing has to record downtime, so nothing can record it wrongly |
| A machine lies about its facts | It can only be offered items its owner already allowed it. A lie about a GPU wastes its own time, and R917's measurements correct the needs over time |

### 8. Build order

The five proposals below have no item numbers yet. Allocate fresh IDs on
acceptance. The existing R927 through R931 already belong to different work
in [Compute Continuity](../prd/compute-continuity/PRD.md). Renumbering those
items could attach their evidence to these proposals. Keep their IDs intact.
A proposal has no delivery status before acceptance. Each can ship separately.

- Leases: the `work_leases` table with atomic set takes;
  take/beat/release/expire with the uptime-guarded sweeper; epoch fencing,
  and the `prepare-commit-msg` hook that writes the trailer; the runner's
  liveness beat and the local progress file (PostToolUse → `last-tool`,
  forwarded in the beat, "stuck?" at 45 min); the token↔machine binding
  with its migration (refuse leases, not commands, on a second machine;
  `legacy:` ids never lease); the holder line on the PRD page. The lease
  beat rides on the runner's existing few-second heartbeat at most once a
  minute. "stuck?" is one config value (45 min) for every tool, per tool
  only once R917 measures a real difference. Follow-up: "looping?" from
  identical consecutive tool calls. Sessions take
  a lease when started for an item (`start.ts`).
- Continuous salvage: per-beat snapshots to `refs/loki/wip/<lease>`,
  "start from the newest wip ref" in the next holder's brief, and their
  clean-up after merge.
- `next()` per account across plans with a plan priority; related
  items returned as one set; free, not parked, unblocked, able, allowed, has
  budget, each with its reason sentence; the item's `needs:` line in
  `parse.ts`; the Workers strip.
- Plan edits: `add`, `drop`, `move` rows; server-allocated ids; the
  edit card; item briefs from the server (file + layer); the daily docs-only
  PR that lands accepted edits.
- `prd_propose` in the Loki chat (and by voice through chatkit's
  Composer), with Accept/Change/Discard.

R922 (job leases) then becomes "use `work_leases` with `subject_kind = 'job'`"
rather than a second design.

### 9. What the review changed (draft 1 → draft 2)

The reviewing session's answers, all adopted:

1. **One table for items and jobs: kept**, with one addition: for jobs,
   fencing stops the side effect where it happens, not only its counting.
2. **15 minutes, and 3. heartbeat:** the draft merged two questions.
   Liveness (the runner, which owns the process) renews the lease; progress
   (a local file touched by PostToolUse, forwarded in the beat) only warns.
   Only loss of liveness frees an item; a live but stuck session is the
   owner's call, because two writers on one branch is worse.
4. **Landing edits only with a build's PR was a bug,** not a UX question:
   workers read their local `PRD.md`, so a dropped item stayed buildable.
   Now briefs come from the server, and edits land daily in a docs-only PR.
5. **Pull stays, but `next()` is per account** across plans, so no machine
   idles on one plan while another plan's item fits it.
6. **No downtime record:** expiry requires 15 minutes of server uptime, read
   from the process's own start time.

And four things draft 1 missed: the commit hook that writes the trailer (A),
continuous salvage to `refs/loki/wip` instead of salvage on expiry and a
push-every-30-minutes rule (B), the token↔machine binding's migration and
way back (C), and set leases so the one-PR rule does not become one PR per
item (D).

The two questions left open in draft 2, answered by the same review: the
lease beat is once a minute, riding on the runner's existing heartbeat;
"stuck?" is one 45-minute config value for every tool until R917's
measurements show a real difference.
