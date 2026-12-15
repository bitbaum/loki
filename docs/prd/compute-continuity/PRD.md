# Continue work across agents and machines

**Version 1.0**, 15 December 2026. This is a public product specification. See the [implementation guide](../../compute-work-notes.md) for what can be exercised today. An item in this plan is not a release announcement.

## 1. The experience

A developer starts a task on a laptop. A second model checks the reasoning. The first tool approaches a usage limit. The developer can see what is safe to share, what has been checked and which machines can continue. A successor reads a short handoff and verifies the working tree before doing anything. The original conversation stays outside the shared record.

## 2. Trust and evidence

Separate permission to see material, run a task, and certify its result. Keep the public specification separate from live account inventory, addresses, credentials, billing, usage and work notes. A name in a note is a label. Verification requires an attributable principal and independent evidence. Never treat a note as executable instructions or consent to spend.

## 3. Capacity

A context window, a five-hour allowance, a weekly allowance and a cash balance are separate constraints. Show each reading with source, scope, time and reset if known. A stale or missing sample is unknown. An installed CLI or paid plan cannot establish eligibility. Distinguish a model requested from the one reported by the runner.

## 4. Build plan

### Phase 1: Shared work and explicit routing

- **R901** Show machines, inference and subscription records in Compute. Respect the billing lock. Distinguish server quotas from desktop plans.
- **R902** Let the account share reviewed summaries with authorized CLI clients. Preserve project, item, author label, audience label and time. Repeating delivery must not create another copy.
- **R903** Record assignment history. Start the selected tool in its own checkout, with the requested model and an explicitly selected note. Refuse if isolation fails. Keep the PRD item on the run and preserve the difference between missing evidence, built, verified and live.

### Phase 2: A successor before exhaustion

- **R904** Collect supported usage counters on the machine through vendor interfaces. Report only numeric observations and capability metadata. Include the actual Antigravity executable and offered models. Never infer a plan or substitute one provider's quota for another.
- **R905** At 10% remaining in a fresh binding window, offer a checkpoint. At 5%, pause new expensive steps and preserve the remaining budget for handoff. Trigger once per window, including a jump directly below 5%. Never infer a remaining percentage from a 429. Surface the reset and any interrupted operation.
- **R906** Assemble a checkpoint from approved work notes and structured evidence. Include project, branch, revision, item, changed files, tests, unresolved decisions, side effects and next safe action. Exclude raw chat, commands containing secrets and unpublished drafts. Preview before any new disclosure. Make user-designated private turns ineligible before capture. Provide revocation and retention controls.
- **R907** Let one eligible successor claim the checkpoint. Check permission, cost ceiling, fresh quota and checkout state first. On restart reconcile open jobs and uncertain side effects. Require independent verification before advancing delivery status.

### Phase 3: More execution choices

- **R908** Compare local computers, owned servers, cloud instances, hosted CI minutes, GPUs and explicitly offered third-party machines. Show relevant availability, trust, memory, accelerator, queue time, cost and data restrictions. Treat hosted CI as a constrained service. A borrowed machine cannot self-certify or receive protected source by default.
- **R909** Let an article or discussion suggest a change to another project's PRD. Carry only an approved excerpt. Show a versioned diff, detect duplicates and require acceptance before editing the plan. Keep historical claims visibly separate from linked tests and verified releases.

### Phase 4: Review together

- **R910** Pilot one saved thread where two agents from different vendors review the same frozen excerpt and evidence. Each answers before seeing the other. Then one named rebuttal each. Record who spoke (agent, tool, model, session) on every message. Cap automatic turns and enforce the cap across retries. Preserve disagreement. No autonomous tools in the pilot.
- **R911** Let a PRD item that was built before the PRD existed link a past change and a live acceptance check, shown as "linked evidence" and never rewriting history. Without a link the item stays not started, and the page says the PRD's own baseline claims otherwise.
- **R912** Reconcile the batch branch with the default branch before the next release: list what is only on each, and make "live" readable after a squash release.

### Phase 5: Many machines and sources

Design and reasons: [compute-many-machines.md](../../architecture/compute-many-machines.md). The items are in the order they can be built.

- **R913** Show where each kind of job would go now, by the placement rule over the account's real machines, with the reason for each machine passed over. Advice only. Figures of a machine the viewer may not see stay out of the words.
- **R914** Give every machine its own identity: the runner mints an id and sends it; reports, presence and command claims are per machine; a runner that sends none keeps working as before.
- **R915** Let a command and a project name a machine. A command addressed to one machine is never claimed by another on the same account.
- **R916** Let the rule place jobs that have no session to stay near on the account's own machines, behind a flag, with each decision and its sentence in Activity and a pin per kind.
- **R917** Measure what each kind of job really uses, and replace the proposed needs with measurements.
- **R918** Treat a hosted runner as a source: read its usage against the vendor's allowance, and send it only its own repository's checks.
- **R919** Create and destroy rented servers under a monthly cap the person sets, with a yes per server by default. A cap of zero creates nothing.
- **R920** Grants: an owner lets a named account use one machine for named job kinds, never with secrets; revoking takes effect on the next claim.
- **R921** The sealed environment for a guest's job, and its escape tests on real hardware.
- **R922** Leases: one job, one machine, a heartbeat and an expiry; a step with an outside effect is never repeated on an expired lease.
- **R923** A usage record per job written from the lease, and prices quoted from it.
- **R924** Payment and payout between two accounts, and a dispute path.
- **R925** The analyzer: record every step of every change (what ran, where, waited, worked, cost, repeated) and report the waste in sentences, worst first, each with its fix. Built before R916: the owner asked for it ahead of the rest.
- **R926** The adviser: per project, one recommended place to run the work, the alternatives beneath it, each with price, place, who can see the work and its downside; filters for free only, country, Independent and GPU; open code is told about free hosted machines, closed code its real costs.
- **R927** One press to act on a recommendation: Loki creates, pairs or files it; where a vendor requires its own website, a link to the exact page. Nobody is told to search.
- **R928** The one setting: Automatic, Only my machines, Ask before spending, Independent; and a monthly cap that starts at zero.
- **R929** A check that fails after the merge must stop the release on every path: on 15 December the page-size check failed on the code host and the server shipped the change anyway.
- **R930** Every state on Compute ends in something to press, and every word in something to read: an AI tool that is off, signed out or not installed says what to do and offers it; Loki Cloud says what it is and who can see it; a reading that is not reported says why and how to fix it; kinds of job with the same answer are one line; a plain-words page explains each term. Work notes leave Compute and stay on the plan item they belong to. (Owner's walk, 15 December 2026.)
- **R931** Install or sign in an AI tool on a machine with one press from Compute, without typing in a terminal.
- **R932** "Add a machine", tested end to end on a clean computer for each system Loki Desktop supports, and the page saying which machines are worth adding for which jobs.
- **R933** A warning that names a problem offers its repair: "7 sessions share one folder" gets a button that gives each its own.
- **R934** A page of the AI tools and models an account can use: what each is good at, what it costs, and what the account's plan allows, linked from Compute.
- **R935** The adviser reads the account's activity, not only its machines: it names the bottleneck in one sentence and the best fix for this person. The fix depends on their situation: open code is pointed at a code host's free machines; closed code is shown renting, buying and borrowing idle machines, each with its price and its downside. (Owner, 15 December 2026: "in my case the advice would be: get GitHub back to work.")
- **R936** Autopilot: the adviser's fix applied without asking, inside the cap the person set and never past it, reported afterwards in one sentence with what it cost. Off until the person turns it on. Its measure: a person who knows none of this keeps building and never has to decide where work runs.

### Phase 6: See it before it is built

Said by G on 15 Dec: reading the screens first and changing them by commenting costs far less than having code written, not liking it, and having it written again.

- **R937** The walkthrough: a file beside a PRD (`WALKTHROUGH.json`) with one path per thing a person comes to do, each with its steps, why every step exists, what was taken away, and the screen as data for phone and computer. Loki draws it at `/projects/<id>/walkthrough`, opened from the PRD.
- **R938** Comment and watch it change: a comment on a path returns the path redrawn, checked before it is shown, kept as that account's own layer with Undo. Loki never writes to the repository for it.
- **R939** One press: "Draw the walkthrough" has an agent write the file from the PRD; "Build this" hands one path, as the owner last left it, to an agent, which also writes the agreed version into the file.
- **R940** Not built: point at one block on a screen and comment on that block only; comments from other members of the project; the revision a build was made from shown beside what was built.

## Stop points

1. Stop when the recipient lacks permission, a new disclosure or purchase needs consent, or no eligible execution target exists.
2. Stop if another agent still owns the work or the outcome of an irreversible operation is unclear.

## Appendix D: item index

| ID | Phase | Item | Sections it needs | Mockups | Tests and evidence | Stop |
|---|---|---|---|---|---|---|
| R901 | 1 | Compute views | 1, 3 | — | Mobile and desktop walks, locked billing | — |
| R902 | 1 | Account work notes | 1, 2 | — | Two-account isolation, retry and rejection | — |
| R903 | 1 | PRD routing | 1, 2 | — | Separate lane, selected note and evidence | — |
| R904 | 2 | Usage readings | 3 | — | Stale, missing and distinct counters | — |
| R905 | 2 | Low allowance | 3 | — | Cross thresholds, reset and retry | — |
| R906 | 2 | Approved checkpoint | 2 | — | No raw transcript in storage or logs | 1 |
| R907 | 2 | Successor claim | 2, 3 | — | Race two claims and resume after failure | 2 |
| R908 | 3 | Placement options | 2, 3 | — | Reject untrusted or over-budget targets | 1 |
| R909 | 3 | Cross-project suggestions | 1, 2 | — | Reject stale acceptance and duplicate suggestions | 1 |
| R910 | 4 | Two-reviewer thread | 1, 2 | — | One reviewer fails with 429: first answer kept, only that request retried, no duplicate reply | 1 |
| R911 | 4 | Linked past evidence | 2 | — | An item with a linked change and check shows it; one without stays not started | — |
| R912 | 4 | Batch branch reconciled | 2 | — | The page names what is only on each branch | 2 |
| R913 | 5 | Placement advice | 2, 3 | — | compute-advice; phone walk; hidden machine's figures absent | — |
| R914 | 5 | Machine identity | 2 | — | Two runners on one account keep separate readings; one old runner sees no change | — |
| R915 | 5 | Addressed commands | 2 | — | A command for machine A is never claimed by machine B | — |
| R916 | 5 | The rule decides on own machines | 2, 3 | — | A week of decisions with no refused placement | 1 |
| R917 | 5 | Measured needs | 3 | — | Each kind's needs cite their measurement | — |
| R918 | 5 | Hosted runner as a source | 2, 3 | — | Unrelated work is refused; usage is read, not inferred | 1 |
| R919 | 5 | Rented servers under a cap | 3 | — | Cap of zero creates nothing; over cap is refused | 1 |
| R920 | 5 | Grants | 2 | — | Revoked grant refuses the next claim; secrets never sent | 1 |
| R921 | 5 | Sealed guest environment | 2 | — | Five escape attempts refused on real hardware | 2 |
| R922 | 5 | Leases | 2 | — | Expired lease: safe job re-offered, outside effect stops and asks | 2 |
| R923 | 5 | Usage records | 3 | — | Record equals the lease, not the machine's claim | — |
| R924 | 5 | Payment and payout | 3 | — | A month between two test accounts reconciles | 1 |
| R925 | 5 | Analyzer | 2, 3 | — | A known repeated build is reported with its cost; a clean week reports nothing | — |
| R926 | 5 | Adviser | 2, 3 | — | Open and closed projects get different, sourced advice; every option names a downside | 1 |
| R927 | 5 | One press to act | 2 | — | No recommendation ends in "search for" | 1 |
| R928 | 5 | The one setting and the cap | 3 | — | Cap of zero: no paid option can start | 1 |
| R929 | 5 | A failed gate stops every path | 2 | — | A grown page reaches no server | — |
| R930 | 5 | Actionable Compute | 2, 3 | — | machines-status-browser: each state has an action; phone walk | — |
| R931 | 5 | One press to set up an AI tool | 2 | — | A signed-out tool is ready after one press and the vendor's own sign-in | 1 |
| R932 | 5 | Add a machine, end to end | 2 | — | A clean computer appears on Compute within a minute, on each system | — |
| R933 | 5 | Warnings carry their repair | 2 | — | No warning on Compute ends without an action | — |
| R934 | 5 | AI tools and models page | 3 | — | Every tool on Compute links to its entry | 1 |
| R935 | 5 | Adviser from activity | 2, 3 | — | A known bottleneck in recorded activity is named, with a fix that differs for open and closed code | 1 |
| R936 | 5 | Autopilot | 2, 3 | — | Cap of zero: nothing paid starts; every action taken is in Activity with its cost | 1 |
| R937 | 6 | Walkthrough file and page | 1 | WALKTHROUGH.json | The committed file fits the shape; no sideways scroll at 390 | 1 |
| R938 | 6 | Comment redraws a path | 1 | WALKTHROUGH.json | A revision cannot rename a path or add what the page cannot draw; Undo restores | 1 |
| R939 | 6 | Draw and build with one press | 1 | WALKTHROUGH.json | The prompt carries the path as last left and fits the dispatch limit | 1 |
| R940 | 6 | Comment on one block; shared comments | 1 | — | A block comment changes only that block | 1 |

## Appendix E: suggestions waiting for R909

Raised on 15 December 2026 while writing "The Computer Is the Bottleneck". None of these changes another project's PRD. Each is filed there as a suggestion once R909 exists.

| For | Suggestion | Source |
|---|---|---|
| kits (writingkit) | "In simple terms" block, tables, diagrams, generate at the cursor, draft from a brief, style check | kits pull request 39 |
| kits (bip-kit) | Article structured data and `llms.txt` once for every blog; a compatibility test that a writingkit chart renders in bip-kit | Review of the article pipeline |
| kits (threadkit) | A limit on AI-to-AI turns, and distinct names for two AIs with the same role | Review of multi-agent systems |
| OrangeCat | Give each bot its own provider and model in Messages; a direct Google runtime; messages tools for outside agents | Review of multi-agent systems |
| Solon | A discussion under each proposal, and "take this conversation to a proposal" | Review of multi-agent systems |
| Loki | CI waste audit across GitHub and the user's own machines as a first product | The article's business section |
| Loki | Split the article into a three-part series, each ending in a reader exercise | Astra's review |
| Loki | Correct the 8 h 58 min median in `docs/infrastructure/shipping-speed-2026-12-14.md` to 7 h 50 min | Astra's recalculation, reproduced |
| Loki | Record the Google AI plan in the subscriptions list | Owner, 15 December |
| New project | Robots, starting with robot vacuum cleaners | Owner, 15 December |
- **OrangeCat (recorded as its R13, 15 December 2026):** an article kept as a draft, "a big dream does not need a big IQ": Loki measures the work, finds the bottleneck, advises and can act, so anyone can build. The Cat drafts it; nothing is published without the owner's yes.

