# Compute: from two channels to many machines and sources

**Status:** phase 0 built (15 December 2026); phase 4 built for Linux and
switched off (24 December 2026); the rest is a design. An item
here is not a release announcement. The build items are in
`docs/prd/compute-continuity/PRD.md` (R913 to R924); this file is why they are
shaped the way they are.

## 1. What exists, checked in the code

| Piece                                                        | Where                                                                                               | State                       |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | --------------------------- |
| Runner: long poll, wake stream, heartbeat with machine facts | `desktop/`, `bridge/`, `src/app/api/control/commands`                                               | Live                        |
| Machine status from the heartbeat                            | `src/lib/status/model.ts`, `read.ts`                                                                | Live                        |
| Placement rule: drop, tier, rank, say why                    | `src/lib/compute/placement.ts`                                                                      | Pure rule, tested           |
| What a job needs                                             | `src/config/job-needs.ts`                                                                           | Proposals, not measured     |
| Sharing modes, prices, subscription sharing                  | `src/lib/compute/{sharing,pricing,subscription-sharing}.ts`                                         | Pure rules, tested, off     |
| Marketplace: listings, requests, access                      | `src/lib/compute/market*.ts`, `src/db/queries/compute-{listings,asks}.ts`                           | Built, behind a switch      |
| Rented servers listed from the account's Hetzner key         | `src/lib/machines/hetzner.ts`                                                                       | Live, read-only             |
| Placement advice over the real machines                      | `src/lib/compute/advice.ts`, `GET /api/machines`                                                    | Phase 0, advice only        |
| Analyzer: where shipping time went, worst first              | `src/lib/analyzer/`, `GET /api/compute/analysis`, Compute → Speed, `scripts/ci/analyze-shipping.ts` | Live for GitHub; reads only |

## 2. The constraint everything else waits on

**A machine is its channel, and there are two channels.** `BuilderChannel` is
`"local" | "cloud"`. That one fact is in five places:

1. `runtime_snapshots` is keyed by `(user_id, channel)`: a second computer on the
   same account overwrites the first one's report.
2. `runner_presence` holds two booleans per account, `localConnected` and
   `cloudConnected`.
3. A command is claimed by channel (`pending_commands`, the `runnerChannel`
   filter): two computers on one account race for the same command.
4. `MachineCard.id` is typed `"cloud" | "local"`, and `profileOf` uses the channel
   as the machine's id.
5. A project's locus is a channel (`execution-access.ts`).

So the placement rule can only ever choose between two machines, a second laptop
cannot be told from the first, and another person's machine has nowhere to
exist. Sharing, renting and hosted runners are all blocked by this, not by the
absence of rules. **Machine identity is phase 1, and nothing after it can be
built first.**

## 3. The model

- **Machine.** A stable id the runner mints once and keeps in its own config
  (a UUID, never the hostname: hostnames repeat and change). It has an owner
  account, a class (`desktop`, `server`, `cloud`), and a name for people.
  `channel` survives as the machine's class of transport, no longer its identity.
- **Source.** Where a machine comes from: `own`, `loki-cloud`, `rented` (created
  and destroyed through a vendor API under a spending cap), `shared` (another
  account's machine, under a grant), `hosted` (a vendor's job runner, such as
  GitHub Actions, that takes jobs but never joins as a machine).
- **Grant.** An owner lets one named account use one machine: which job kinds,
  when, never with secrets, at what price (zero is a price). A grant is revoked
  by deleting it and takes effect on the next claim. Rules exist in `sharing.ts`.
- **Job.** A kind (`job-needs.ts`), its measured needs, and a data class:
  `secret` (carries keys), `private` (code that must not be read by others),
  `open` (anyone may read it). The data class, not the job kind, decides which
  tiers may run it.
- **Lease.** The binding of one job to one machine: an idempotency key, a
  heartbeat, an expiry. A machine that stops reporting loses the lease; the job
  is offered again only if it declared itself safe to repeat. A step with an
  outside effect (deploy, payment, message) is never repeated on an expired
  lease: it stops and asks.
- **Placement.** The existing pure function. It receives machines of every
  source as `MachineProfile` and needs no change to its shape.

### Three permissions, kept apart

| Permission         | Own machine | Loki Cloud | Rented | Shared by someone you named | Hosted runner                | A stranger     |
| ------------------ | ----------- | ---------- | ------ | --------------------------- | ---------------------------- | -------------- |
| See the work       | yes         | yes        | yes    | only `open`                 | only that repository's       | only `open`    |
| Run the work       | yes         | yes        | yes    | yes, sandboxed              | yes                          | yes, sandboxed |
| Certify the result | yes         | yes        | yes    | no                          | for that repository's checks | no             |

A machine that may not certify can still be useful: it can search for a failure
and return a reproducible example, which a certifying machine confirms cheaply.
A "passed" from a machine that may not certify is a hint, never evidence.

## 3a. What the person sees

The owner's rule (15 December 2026): "I don't want to know about it. I just
know that I will get the best deal for wherever it's being done." So the model
above is for Loki, not for the person. The person gets:

- **One setting, three answers.** _Automatic_ (the default: Loki picks the
  cheapest place that is allowed and fast enough), _Only my own machines_, and
  _Ask me first when it would cost money_. Everything else is an exception the
  person opens on purpose.
- **One sentence per job.** "Built on your laptop, free." "Checked on GitHub's
  machines, free." "Ran on Anna's PC, CHF 0.04." The reason is one tap away and
  never in the way.
- **One number for money:** spent this month against the cap they set. Zero is
  the default cap, and at zero nothing that costs money can start.
- **Four kinds of thing, named in plain words,** in this order on the page:
  _AI_ (the tools and models you are signed in to, and how much of each
  allowance is left), _Your machines_, _Rented and free machines_ (servers you
  rent, and the free machines a code host gives your project), _Other people's
  machines_ (shared with you, or offered for a price).
- **Lending is one switch** on a machine you own: off, people I name, anyone.
  The safe defaults are already chosen: never your files, never while you are
  using it, stop at once when you say.
- **Nothing to learn first.** A person who has connected nothing sees Loki
  Cloud doing the work and one line saying they can add a machine if they want.

"Best deal" has an order, and it is fixed so that it can be explained: allowed
(by the data it carries) first, then free before paid, then fast enough, then
cheapest. Loki never picks a paid place while a free allowed one would do, and
says so when it had to.

## 3b. The adviser and the analyzer

The owner's brief (15 December 2026), kept as the measure for every screen:
Loki is a marketplace for compute and for AI; it does the choosing, says why,
and names the alternatives; it optimises for the person's mental effort, clicks,
page loads and visits to other websites, without lowering quality; it keeps
people aware of each option's downsides; and it measures everything.

**The adviser** answers one question per project: where should this work run?

- It reads facts first: is the code open or closed, what machines the account
  already has, what each vendor allows free, what the person has capped.
- It recommends one option and shows the others beneath it, closed by default.
  Each option carries its price, where the machine is (country and operator),
  who can see the work, and its downside in one sentence.
- An open project is told that a code host's free machines are the best deal.
  A closed project is told what its real choices cost, and that opening the
  code is one of them, with what that would change. Loki never opens code for
  anyone.
- If nothing the account has will do, it says what could be added: a machine
  to rent, one to buy, one a person could share, each with a figure.
- Filters, not settings pages: free only, in this country, no large companies
  (the **Independent** answer: own code host, own or trusted machines, payment
  without a card, builds that two unrelated machines must reproduce), has a GPU.
- Acting on a recommendation is one press. Loki opens the account, makes the
  key, pairs the machine or files the request itself. Where a vendor insists on
  a step in its own website, Loki links to that exact page and says what to
  press. A person is never told to search for something.

**The analyzer** is the same measurements turned on the work already done.

- Every step of every change is a record: what ran, on which machine, how long
  it waited and how long it worked, what it cost, and whether it was repeated
  work (the same tree checked twice, the same app built twice).
- It reports in sentences, worst first: "Changes wait 5 minutes for checks; 3 of
  those repeat work already done." "This check runs after the merge; moved
  before it, the failure on 15 December would have cost nothing."
- Each finding carries its fix as one press where Loki can make it, and as a
  filed item where it cannot.
- It is built before the market: a market that cannot show what it saved has
  nothing to sell.

## 4. Phases

Each phase works with the released runner that precedes it, and each is behind
its own flag until its acceptance tests pass on real machines.

**Phase 0: advice (built).** The rule runs over the account's real machines and
the Compute page shows where each kind of job would go and why. Nothing is
routed. Purpose: watch the rule be wrong on real data before it may decide.

**Phase 1: machine identity.**

- The runner mints `machineId` and sends it with every heartbeat, command poll
  and stream connect. A runner that sends none is `legacy:<channel>`.
- `runtime_snapshots` gains `machine_id`; the key becomes `(user_id, machine_id)`.
  Backfill existing rows as `legacy:<channel>`. Readers that ask by channel get
  the most recently seen machine of that channel, so nothing breaks.
- A command may carry `machineId`. Claim rule: the channel must match as today,
  and if the command names a machine only that machine may claim it.
- Presence becomes a row per machine; the two booleans are derived.
- A project's locus may name a machine; a locus that names a channel keeps
  meaning "any machine of that channel", which is today's behaviour.
- Done when: two desktop runners on one account both appear, each keeps its own
  readings, a command addressed to one is never claimed by the other, and an
  account with one old runner sees no change.

**Phase 2: the rule decides, on your own machines.** Only for kinds with no
session to stay near (`small-check`, `visual-walk`, `build`). A coding session
stays where its project is set. Every decision is written to Activity with its
sentence. A person can pin a kind to a machine. Done when: a week of decisions
on real machines shows no job sent to a machine that then refused it.

**Phase 3: sources that are not your computer.**

- _Hosted runners._ A source that takes jobs for one repository's checks. Loki
  reads its usage, counts it against the vendor's allowance, and treats it as a
  constraint, not as general compute: a vendor's terms forbid using a CI runner
  for work unrelated to the repository, and the November restriction is what
  that costs.
- _Rented servers._ Create and destroy through the account's own vendor key,
  under a monthly cap the person sets, with an explicit yes for each new server
  until they say otherwise. Off by default. Loki never rents on its own account
  for a person.
- Done when: a build can run on a hosted runner or a rented server by rule, and
  a cap of zero means nothing is ever created.

**Phase 4: machines of people you name (built for Linux, 24 December 2026, see
"Sharing a computer").** No money. Each job runs in a sealed container with no
network but a short allow-list enforced outside it, hard limits on processor,
memory, disk and time, and fresh files per job. Only `open` data is sent. The
owner sees every job and can stop any at once. The first design named a small
virtual machine (Firecracker) here; a container was built instead, because it
works on the computers people have today without the administrator's password.
Still open: a virtual machine, macOS and Windows, and giving way when the owner
comes back.

- Done when the escape list fails on real hardware: read a host file, reach the
  local network, survive the job, exceed a limit, read another job's data. Each
  is an automated test that must be refused.

**Phase 5: metering and money.** A usage record per job (machine, seconds,
processor, memory, GPU, bytes), written by the server from the lease, never
taken from the machine's own claim alone. Prices from `pricing.ts`. Payment and
payout through `paykit`. A dispute path. Done when a month of records between
two test accounts reconciles to the cent.

**Phase 6: an open market,** only if phases 4 and 5 show demand and no escape.
Reputation, redundancy for results (two machines that cannot collude, or a
certifying re-run), and legal terms come first.

Robots are a separate plan. They share the grant and the lease, and add physical
safety and liability, which this document does not cover.

## 5. Rules that must hold in every phase

1. A reading that was not reported is unknown, never zero and never "enough".
2. A machine's own word about itself is a claim. What the server measured from
   the lease is the record.
3. A job is never sent to another machine behind the person's back; a fallback
   that exists is named on the page before it is ever used.
4. Secrets go only to machines that may certify.
5. Nothing is rented or bought without a cap the person set.
6. A step with an outside effect is never repeated on doubt.
7. The older runner keeps working through every migration.

## Sharing a computer with a person (24 Dec 2026)

`machine_shares` holds one row per invited person and computer, named by the
owner's account and the machine id together. The rules are in
`src/lib/machines/shares.ts`: an open link is taken once, either side ends it
at once, and a guest is told the computer's name and whether it is on.

A share is not an account's own work. The claim query only ever hands a runner
the commands of its own account, and nothing in the sharing code writes a
command. A guest's work is a **guest job**, in its own table.

The operator's switch is `LOKI_COMPUTER_SHARING`. Off, nobody can be invited,
no job is handed out, and a running one is told to stop at its next report.

### A guest job

A command, by itself or on a public repository at a branch or commit
(`src/lib/guest-work/contract.ts`). It never carries a secret, because the
computer's owner can read all of it, and the guest is told so above the Run
button. `guest_jobs` goes through: waiting (for the owner's yes), queued,
running, done, failed, stopped, refused.

- **Who may start it.** The mode is read when the computer asks, not when the
  job was sent. _Ask me_ needs the owner's yes per job. _When idle_ hands it out
  only while the runner can prove that nobody uses the computer
  (`desktop/src/main/guest/idle.ts`: wall power, little load, no session at
  work, ten minutes without a key or a locked screen; what cannot be read counts
  as in use). It looks before the start only: a job that runs goes on when the
  owner comes back, at low priority. _Trusted_ starts at once.
- **The claim.** One guest job at a time per computer. The runner asks with its
  own token and machine id (`/api/machines/guest-work/runner`) and reports every
  two seconds. Each claim and each report looks at the share again, so its end,
  by hand or by its end date, stops the work within seconds. A claim runs out 90
  seconds after the last report; the job is then failed and never started again.
  A runner that hears nothing for 60 seconds stops the job by itself.

### The seal

`desktop/src/main/guest/seal.ts`: one throw-away container per job, by rootless
Podman, else Docker, from one official image named by its digest.

- No network, no capability, no new privileges, a system call filter (Docker's
  own; Podman's lets a job make a new user space, so it is made as strict),
  a read-only system, the user "nobody", nothing of the runner's environment.
- Half the processors, at most half the memory and 6 GB, 512 processes, 30
  minutes, 512,000 characters of output.
- **Files live in memory** (a tmpfs inside the memory limit), not in a folder on
  the owner's disk. A folder has no hard size limit without the administrator's
  password; a tmpfs has, and nothing a guest wrote ever reaches the disk. The
  price: a job's files have to fit in 60% of its memory.
- Mounted from the owner's side are only the job's own door socket and two empty
  name files. The finished container is read back and refused if anything differs.
- **The repository** comes as one archive from the code host, fetched as bytes by
  the runner and unpacked inside the seal. No git runs on the owner's side, so no
  hook, submodule, filter or saved password can take part. The price: a job has
  no Git history.
- **The door** (`door.ts`) is the only way out: a proxy in the runner, reached
  over a unix socket. It passes port 443 of named package stores, only to a
  public address it looked up itself, and only when the TLS greeting asks for
  that same name. What remains: a guest can talk to those stores from the
  owner's internet address, up to 8 MB up and 1 GB down per job.

### The escape list

`desktop/src/main/guest/escapes.ts` tries each way out through the same code a
job runs through: the owner's files and home, this computer's and the network's
addresses, the metadata address, the container tool's socket, more privileges,
more memory, processes, disk, time or output, outliving the job, another job's
files, links and archive names that point outside, and the door with another
site, another name or a private address. It runs in two places:

- on GitHub's Linux machine with rootless Podman and with Docker, when these
  files change (`.github/workflows/guest-seal.yml`). There the same tries are
  first made without a seal and have to get out;
- on the owner's computer, when they let guests in, after each start of Loki
  Desktop and once a day. One open way means the computer takes no guest work,
  and Compute says why.

A container is not a virtual machine: it shares the owner's Linux kernel, and an
unknown hole in that kernel is not on any list. That is why guests are people
the owner names. The market for strangers (phase 6) needs a virtual machine.

Only Linux is supported. A Mac or Windows computer reports that it cannot take
guest work yet.

## The marketplace (24 Dec 2026)

`LOKI_MARKETPLACE_OPEN=1` opens it. Publishing and starting access also need
`LOKI_COMPUTER_SHARING=1`, because the access is a `machine_shares` row made by
`grantMachineShare`; the marketplace has no second kind of access. The rules
are pure functions in `src/lib/compute/market.ts`.

- **A listing** (`compute_listings`) is one of its owner's own computers, found
  by id in `machines` on the server. What it says about the computer is what the
  computer reported, copied again each time it is published. One listing per
  computer. A computer silent for a week is not shown.
- **Only a computer that proved its seal.** Publishing, being shown, saying yes
  and starting access all need guest work switched on there and a passed test of
  the seal (`machines.guest_seal`).
- **What a guest gets** is guest work as described above, in "when idle" mode:
  commands of up to 30 minutes, part of the memory, no graphics card. The
  listing page says so next to what the computer reported.
- **A request** (`compute_asks`) copies title, price and way to pay when it is
  made. asked → accepted (priced) → active → ended; a free one goes from asked
  to active. It can be declined or withdrawn until it is active. Every move is
  one UPDATE that names the state it starts from, so a second press does
  nothing. Making the share passes through "starting": one caller claims it,
  and a claim whose caller died can be taken again after two minutes.
- **Ending.** The share carries its own end date. A request whose time is up, or
  whose share was ended on Compute, reads as ended without a job that runs.
- **Money.** Loki holds, moves and promises none. A priced listing carries its
  owner's page on orangecat.ch, no other host is accepted, and the owner says
  when the payment arrived.
- **Trust.** A confirmed email address, limits per account, an agreement to
  the rules (`/terms/marketplace`) kept per side with its version and time in
  `marketplace_consents`, reports, and the site owner's pause in
  `/admin/marketplace`. Closing the switch stops new listings, requests and
  access; declining, withdrawing and ending always work.
- **What a stranger sees.** The owner's public name, the listing and the
  reported facts. Never an address, a computer's id or its name; a guest's
  Compute page names the computer by the listing's title.

This is less than phases 5 and 6 above ask for: no metering, no reputation, no
dispute path, and strangers get the same container as invited guests, not a
virtual machine. Those stay open, and are the reason to weigh before switching on.

`LOKI_COMPUTE_SALES_OPEN=1` is the other switch. It puts the Loki Cloud offers
on sale: people ask, the site owner answers in `/admin/marketplace` and may set
a price there, and until one is set the page says "Price on request".
