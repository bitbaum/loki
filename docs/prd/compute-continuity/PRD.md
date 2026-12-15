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
