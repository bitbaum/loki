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
| CT06 | Record immutable handoff events with outgoing and incoming run, agent and model labels, machine/builder channel (`cloud` vs `local`), timestamps, transferred item and evidence references. Reuse existing event and delivery data. | The activity history answers who did what, on which machine, what was claimed, what was verified and which revision deployed. |
| CT07 | Preserve security and permission boundaries on transfer. Include selected project context by default; expose an explicit preview for larger author-approved attachments. | Another model does not receive credentials, raw transcripts or private user data simply because the previous run could read them. |
| CT08 | Track token/provider budgets, 5-hour rate-limit windows and cooldown recovery timers per runner where the adapter reports them. Surface the reason and estimated recovery time when a switch is proposed, and preserve manual choice alongside autopilot failover. | Budget or rate-limit exhaustion prompts a useful recovery path with clear recovery countdowns, skips cooling-down runners during fallback, and avoids surprise charges or silent failures. |
| CT09 | Treat receipts, PR state, deploy state and live checks as distinct events, attributed to the machine that ran them. Queue checks through the existing forge lane and prevent duplicate verification of the same candidate. | The next agent can tell a queued check from a passed check, see which machine ran the build/commit/push, and follow links to the actual receipt or run. |
| CT10 | Verify UI and workflow using the Heidi PRD as an acceptance example. | One agent completes a small Heidi item, a different model takes the next item, and the owner can follow both in Loki without reconstructing the history manually. |

## Order and delivery

1. Make the existing handoff portable and test exactly what is exported. *(Shipped: `SessionHandoff.tsx` + `scripts/test/session-handoff-export.ts`.)*
2. Add cooldown / recovery-window detection (`src/lib/agent-cooldown.ts`), structured handoff packets with switch reason & machine provenance (`src/lib/session-handoff.ts`), and integrated preview + switch-with-handoff (`POST /api/control/switch-agent`, `SessionHandoff.tsx`, `CapacityIssueBanner.tsx`). *(Shipped in this branch.)*
3. Add canonical PRD checklist parsing and per-runner / per-machine attribution view (`src/lib/prd-checklist.ts`, `src/components/control/PrdProgressPanel.tsx`). *(Shipped in this branch; wire to live repo PRD files per project next.)*
4. Wire transactional ownership claims and immutable `handoff` events into the orchestration runner/dispatcher, plus retry and idempotency tests before automatic recovery handback.
5. Run the two-model Heidi journey on mobile (390px) and desktop, checking empty/failed states and exact commit/PR/deploy provenance.
6. Publish the public OrangeCat article describing verified behaviour while keeping private transcripts separate.

No silent change to a project’s preferred model or active runner is made by copying a handoff. Clicking **Switch & hand off** explicitly previews the brief, records the switch reason, and hands off to the selected ready runner.
