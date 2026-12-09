Last verified: 2026-12-09

# Continuing a product project across models in Loki

## Why this matters

A long product session produced the Heidi roadmap, a private transcript, an OrangeCat article draft, public page revisions and a 58-item PRD. The next agent should be able to continue implementation without reading the entire conversation. The owner needs to see who did which work, what was tested, where the delivery stands and what will happen when a model exhausts its context or budget.

The Heidi backlog is [Heidi product requirements and delivery plan](https://github.com/bitbaum/heidi/blob/27f677c2d6083aea70a7b726e43367382233fb6a/docs/product/heidi-product-requirements.md). That document is the requirements source for Heidi. Do not copy its 58 items into a new Loki-only roadmap.

## Existing producers and first implementation

The Control project card and profile already read the last saved project session. The run handoff adapter projects agent-reported changes, tests and next steps into chat. The dispatch machinery already has an agent switch and project preferences. Memory has a project handoff export and the project activity ledger already associates runs, prompts and commits. Use those producers. The current slice adds explicit copying of the existing saved handoff from Control for transfer to a different runner or model, using the same fields the UI displays. It does not change the dispatch or ownership state.

## Requirements for the next work

| Item | Behaviour | Acceptance |
|---|---|---|
| CT01 | Attach the canonical PRD, approved scope, checklist item IDs and durable evidence to a project. Treat Markdown as a readable projection and preserve the underlying sources. | Updating one item appears on the project and next-run context without duplicating a second list. |
| CT02 | Show project, active acceptance item, repo, worktree, branch, commit, unresolved decisions and next action on one screen. Collapse history by default. | On a 390px viewport the user can see what is active, who owns it and how to continue. |
| CT03 | Preview the handoff before dispatch. Include authoritative source links, changes, risks, checks and exact remaining acceptance. Keep unverified agent claims labelled. | A different model can identify and perform the next task without the predecessor’s raw transcript. |
| CT04 | Change agent or model on the same project and checklist item. Save a checkpoint before releasing ownership. Handle a manual handoff, context exhaustion, usage limit and unavailable runner distinctly. | An interrupted run transfers exactly one active claim. No duplicate execution occurs when a previous runner comes back. |
| CT05 | Make continuation recoverable if the old run cannot write a final summary. Reconstruct a limited checkpoint from the saved project context, branch, commits and observed evidence, showing what is unknown. | A killed run recommences without rewriting dirty work or treating a missing summary as success. |
| CT06 | Record immutable handoff events with outgoing and incoming run, agent and model labels, timestamps, transferred item and evidence references. Reuse existing event and delivery data. | The activity history answers who did what, what was claimed, what was verified and which revision deployed. |
| CT07 | Preserve security and permission boundaries on transfer. Include selected project context by default; expose an explicit preview for larger author-approved attachments. | Another model does not receive credentials, raw transcripts or private user data simply because the previous run could read them. |
| CT08 | Count token/provider budgets and resource limits per run where the adapter reports them. Surface a reason when a switch is proposed and preserve manual choice. | Budget exhaustion prompts a useful recovery path without a secret automatic restart, surprise charges or pretending a model has simply disappeared. |
| CT09 | Treat receipts, PR state, deploy state and live checks as distinct events. Queue checks through the existing forge lane and prevent duplicate verification of the same candidate. | The next agent can tell a queued check from a passed check, and the UI links to the actual receipt or run. |
| CT10 | Verify UI and workflow using the Heidi PRD as an acceptance example. | One agent completes a small Heidi item, a different model takes the next item, and the owner can follow both in Loki without reconstructing the history manually. |

## Engine and machine controls

Use one run view with two independently editable choices: **Engine** shows the CLI, model, provider connection and usage state. **Machine** shows the runner, location, availability and the capabilities relevant to the task. Show the effective pair and where the worktree lives. A browser session, verification job or deployment can run elsewhere, so show their actual machines on the relevant activity rows.

| Item | Behaviour | Acceptance |
|---|---|---|
| CT11 | Show and change the engine and machine within the same run view. Show the effective choice, whether it is pinned or automatic, the reason a pairing is unavailable and the fallback policy. | From one screen the owner can change just the engine, just the runner, or both, preview the consequences and cancel. CLI sign-in, model availability, stale machine heartbeat and missing browser capability have distinct states. |
| CT12 | Before moving to another machine, confirm the revision and working changes can be transferred, the target can run the chosen CLI, and the old writer has been fenced. Keep browser authentication on its authorised machine or profile. | Move a partially implemented item from Hetzner to the laptop without losing edits or granting the new runner unrelated credentials. If transfer cannot be verified, preserve the work and show an actionable blocker. |
| CT13 | Show where work, browser use, verification, build and deployment actually happened, with links to receipts or runs where available. Keep manual control and no automatic fallback as valid settings. | The owner can trace a Heidi task completed on Hetzner, checked on the laptop and deployed elsewhere, and can see each automatic switch and its reason. |

For a phone-width view, keep the active task, current engine and current machine visible together. Give the user one place to change the pairing. Put compatibility, account budget, worktree transfer and history behind the choices they affect. Reuse Loki’s current project profile, dispatch choices, runner telemetry and activity history.

## Order and delivery

1. Make the existing handoff portable and test exactly what is exported.
2. Bind canonical checklist references and known implementation evidence to a shared project projection.
3. Wire preview and transactional ownership to the existing dispatch/switch path. Add retry and idempotency tests before automatic recovery.
4. Add the history view and run the two-model Heidi journey. Check mobile and desktop, empty and failed states, and exact commit/PR/deploy provenance.
5. Review a public OrangeCat article after actual behaviour can be described. Keep the private Heidi transcript separate.

No change to a project’s preferred model or active runner is made by copying a handoff. The continuation brief is a user-controlled transfer mechanism while the integrated flow is being built.

## Implementation checkpoint

Observed on 2026-12-09 from Git and source in the two Loki worktrees. These items are in development.

| Items | Agent and evidence | Next acceptance |
|---|---|---|
| CT03, CT05 | Codex committed the portable handoff export in `b8cab0510`. Antigravity Neon added a preview in the working tree on `feat/model-handoff-failover-prd`. | Confirm the incoming runner receives exactly the approved context after a restart. |
| CT01, CT02, CT06, CT09 | Neon added a Markdown parser and preview component. The branch has no observed project binding or immutable handoff-event consumer. | Bind the canonical repo file to the project and show item, agent, machine and evidence from actual delivery events. |
| CT04, CT08 | Neon's API change accepts a brief and places it on the pending command. The inspected references stop at dispatch. | Deliver the brief to the incoming runner and verify one ownership transfer on retries. Distinguish context exhaustion, temporary cooldown, weekly usage limits and sign-in failures. Use the provider reset window when available. |
| CT11–CT13 | Codex specified Engine and Machine controls in `564284667`. Neon's worktree is based on the earlier export commit and has no integrated controls. | Carry these requirements forward with Neon's changes. Demonstrate the same-machine switch before attempting a verified cross-machine move. |

The recovery worktree is `/home/g/dev/loki-wt/model-handoff-failover-prd`. Git showed Neon’s implementation as uncommitted when the quota interruption was reported. Preserve those files and review them against the incoming runner, event and project consumers before declaring the flow usable. The first acceptance run should use [Heidi's canonical delivery plan](https://github.com/bitbaum/heidi/blob/27f677c2d6083aea70a7b726e43367382233fb6a/docs/product/heidi-product-requirements.md) and its linked implementation checkpoint.
