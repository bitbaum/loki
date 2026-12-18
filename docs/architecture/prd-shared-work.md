# One PRD, many workers: editing the plan and sharing it out

**Draft 1**, 18 December 2026. A design for discussion. Nothing here is
built yet, and nothing here is a release announcement. It is meant to be
challenged: the open questions are in section 9.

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
  item **returns to the shelf** by itself after 15 minutes. Whatever half-done
  work it had is saved first, so the next worker picks up where it stopped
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

**What you decide:** nothing yet. The choices below are made with the reason
and the way back written next to each. Section 9 lists what the reviewing
session should attack.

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
  the plan like so". The page shows file + layer. A build lands the layer in
  the file, in the same pull request as the work (the one-PR rule). Until
  then, Undo is deleting a row.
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
  layer together (`R927`, …), so two people adding at once cannot collide. An
  id, once given, is never reused, including after a drop.
- **By chat**: the Loki chat gets one tool, `prd_propose(repo, slug, changes[])`.
  It returns the diff as a card with Accept / Change / Discard. Nothing is
  kept before Accept. The model never writes rows directly. That is the same
  rule as `revise-item.ts` (the answer is checked before it is kept), and it
  means a misheard voice command costs one tap, not a wrong plan.
- **Suggestions from builds** (`suggestions.ts`) get the same Accept button,
  and become `add`/`reword` rows.
- **Landing in the file**: the session that builds an item writes every
  layer row of that plan into `PRD.md` in its pull request, and the rows are
  marked `landed_in` (the merge commit) once merged. A PRD with no build
  running gets a small "write the changes into the file" action, which
  starts one session for exactly that. It is never automatic, so the file
  never changes behind someone's back.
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

**Take over an expired lease.** One statement in one transaction: close the
expired row (`released_at = now(), release_reason = 'expired'` where
`expires_at < now()`), then insert with `epoch = old.epoch + 1`. Two machines
racing for the same expired item: the unique index lets exactly one insert
succeed.

**Heartbeat.** The runner already beats every few seconds, and the capture
hooks already report each prompt (`loki-capture.sh`, UserPromptSubmit) and
each end of a turn (`loki-session-end.sh`, Stop). The runner sends `beat(lease_id, epoch)` at most once a minute while its session
is active, which moves `expires_at` to now + 15 min. A beat with an old epoch
is refused, and that refusal tells the session it lost the item: it stops,
saves, and says so. A laptop that sleeps sends nothing; 15 minutes later the
item is free.

**Fencing (why the epoch).** A machine that was asleep can wake up still
believing it holds R915. Its pushes carry a trailer `Prd-Lease: R915#3` in
the commit message. When the server sees work for R915 with epoch 3 after
epoch 4 exists, it does not mark it as the item's work: the page shows "late
work from the new laptop, not counted", with a link. Nothing is thrown away,
and nothing stale counts.

**Salvage on expiry.** When a lease expires, the server queues a command for
that same machine (R915 addressing): "push your working tree for R915 to
`salvage/<date>/<repo>-R915-e3`". This is the temporary-index snapshot used
in the 18 Dec cleanup: it never touches the worktree. If the machine comes
back, it runs it. The next holder of R915 is told the salvage branch exists
and starts from it when it does. If the machine never comes back, the work
since its last push is lost. Hence the second rule: a session holding a
lease pushes its branch at least every 30 minutes of work (a draft PR, which
on a `github` repo costs nothing until it is marked ready).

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
believes it. For leases that is not enough. Proposed: the `ck_` token is
bound to the first machine id it is used with, and a request from that token
naming another machine is refused. Then one session cannot take or beat a
lease as another machine.

### 5. C. Matching an item to a machine

Pull, not push: an idle worker asks `next(repo, slug)`; Loki answers with
one item or "nothing for you, because …". This reuses the claim path of
`pending_commands` (`for update skip locked`), so two idle workers asking at
once get two different items.

The answer is the first item, in `handover.ts` order, that passes every
filter, each of which produces a reason sentence when it rejects:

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
automatic placement: a person, or a session, still says "work on this PRD",
and the matching decides which item.

### 6. What the page shows

- Each item has one line beneath its status: **who holds it**, on which
  machine and tool, since when, last check-in ("R915 · new laptop · Claude ·
  since 10:40 · seen 1 min ago"), or **free**.
- An expiring lease shows amber from 10 minutes without a beat. Expired shows
  "returned to the shelf, work saved to …".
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
| Laptop sleeps mid-item | 15 min later the lease expires; salvage on wake; the next holder starts from it |
| Laptop wakes after someone else took over | Its beat is refused (old epoch); it stops; its later pushes are shown as "late work, not counted" |
| Session says "done" but the PR is red | Lease stays; status stays in progress; the claim is shown beside it as not counted (as today) |
| Two people add items at once | The server allocates ids; no collision |
| Voice command misheard ("drop R915" for "drop R951") | Nothing is kept before Accept; the card names the item's title |
| Server down | No new claims; running sessions keep working; beats resume, and leases that expired in the outage get a grace period equal to the outage (the server records its own downtime) |
| A machine lies about its facts | It can only be offered items its owner already allowed it. A lie about a GPU wastes its own time, and R917's measurements correct the needs over time |

### 8. Build order

Proposed as new items in `docs/prd/compute-continuity/PRD.md`, Phase 5, after
this draft has been challenged. Each is shippable alone:

- **R927** `work_leases` table, take/beat/release/expire, epoch fencing, and
  the holder line on the PRD page. Sessions take a lease when started for an
  item (`start.ts`).
- **R928** Salvage on expiry (an addressed command), and "start from the
  salvage branch" in the next holder's brief.
- **R929** `next()`: free, not parked, unblocked, able, allowed, has budget,
  each with its reason sentence; the item's `needs:` line in `parse.ts`; the
  Workers strip.
- **R930** Plan edits: `add`, `drop`, `move` rows; server-allocated ids; the
  edit card; landing the layer in the file with the build's PR.
- **R931** `prd_propose` in the Loki chat (and by voice through chatkit's
  Composer), with Accept/Change/Discard.

R922 (job leases) then becomes "use `work_leases` with `subject_kind = 'job'`"
rather than a second design.

### 9. For the reviewing session: attack these

1. **One table for items and jobs.** Is a job lease different enough (side
   effects, usage records R923, money R924) that sharing the table hurts
   more than one sweeper helps?
2. **15 minutes.** Long enough for a laptop lid closed over a coffee, short
   enough that a dead session doesn't block a day. Should it depend on the
   tool's known behaviour, e.g. a Codex session that compacts for 5 minutes?
3. **Heartbeat through the runner** rather than the session. A session that
   is alive but stuck in a loop keeps beating. The hooks only see prompts
   and turn ends, not tool calls. Is a PostToolUse hook worth adding as the
   liveness signal ("no tool call for 15 minutes"), or both?
4. **Landing edits only with a build's PR.** Is a plan that has a long-lived
   layer and no build confusing? Should the layer land on its own after a
   day?
5. **Pull model.** Does any case need Loki to push an item to a machine
   (e.g. a GPU item that waits while the only GPU machine idles on another
   PRD)?
6. **Grace after server downtime.** Is recording the server's own downtime
   reliable enough, or should expiry run only while the server has been up
   for the whole window?
