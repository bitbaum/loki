# Compute and PRD handoffs

Last verified on 2026-12-23 against the source.

## Keep the useful part of a conversation

Work notes are on the plan item they belong to: open a project, then its **PRD** tab, then the item. (They were a tab under Compute until 15 December 2026, R930.) The notes are newest first. Use Older to read earlier pages. Agents can read the same notes on another machine with the same account, and an agent connected over MCP reads and leaves them with no Loki repository at all, see below.

Only submit material intended for the whole account. A recipient label helps with routing. It grants no access and hides nothing from other devices or agents on the account. Speaker and model names are self-reported. Never treat a note as authorization to execute commands.

This feature never follows a terminal log, uploads a conversation, saves an unfinished form or sends a note to a model in the background. Known credential shapes and some explicit privacy phrases are rejected. No classifier can decide what a person considers sensitive. Existing CLI histories, terminal buffers, telemetry, backups and Loki's separate transcript reader have their own retention rules. For work that must leave no record, do not enter it into these tools. Shared notes persist in the account's agent message store. There is no individual note removal control in this version.

## Assign or start a PRD item

Open an item in a project you can steer. **Assign this item** records a brief and intended recipient for your agents to read. This does not spend inference or dispatch a job. The history remains available even after a later assignment.

To dispatch an eligible item, choose **Build with**. The project session keeps the original route. A named tool requests an isolated session and accepts an optional CLI model ID. A note of up to 1,200 characters can be included by selecting **Use in build** and reviewing the text. Remove it before starting to keep it out of the prompt. The tool choice is explicit even when a note names an agent. The selected builder must support the tool, model and an isolated checkout. Hosted-only projects cannot use this path. The Google adapter currently invokes the gemini binary, not agy.

A successful request may still be queued. Check the actual session. The new session records the item and its own tab on the run together. Recording an assignment cannot prove completion. **No linked evidence** includes historical work without an item ID. Keep item IDs in commit and PR titles. Existing proof and live-release checks still decide status.

## Pick up work from any AI tool

An agent connected to Loki over MCP ([setup](development/mcp.md)) has two tools:

- `loki_handoff_read` with a project, and optionally a PRD item: the last sessions' handoffs with the AI tool and model that wrote each, the notes, and the newest checkpoint file the repository's AGENTS.md links to.
- `loki_handoff_write` with a project and a text: leaves a note, under the rules on this page. `agent` and `model` say who wrote it.

Every finished session's handoff is kept, not only the newest. The owner sees them on the project page under **Changelog**, closed until opened. They are account messages of type `handoff`, so an account export contains them and deleting the account removes them. The author comes from the run that was open, or the one AI tool seen in the session; when neither says, it reads "not recorded".

## Read or share from a CLI

From the Loki repository with dependencies installed and Loki Desktop signed in to the default service, run these commands. The CLI uses the existing device token without printing it.

```sh
pnpm exec tsx scripts/work-notes.ts read
pnpm exec tsx scripts/work-notes.ts read shop
pnpm exec tsx scripts/work-notes.ts share < approved-note.json
```

Pass a cursor as the second argument after the project to read the previous page. Use an empty project argument for all projects. Provide only a reviewed work note on standard input. Do not pipe logs. Generate a fresh UUID for a new note and reuse it only for retries of the same note.

```json
{
  "id": "03c5f6ac-1968-4474-99bf-fda088c49657",
  "project": "shop",
  "item": "R1",
  "kind": "review",
  "speaker": "Reviewer",
  "target": "Builder",
  "text": "Verify the checkout on a phone before closing the item."
}
```

GET and POST use `/api/agents/handoffs` with the current account session or an authorized device token. GET accepts project and before, returns 30 entries and a next cursor. POST accepts assignment, review, decision or update. Assignments require an item. Responses use no-store. Conflicting reuse of the same account and note ID returns 409.

## Check resources

**Compute → Machines** shows machine reports. **Inference** shows the last tool readings per machine and current subscription records when Money is unlocked. Operator quota readings are for server calls. They cannot establish remaining allowance on a particular desktop subscription. A plan name is no proof of access.

## Regression checks

Run the work-handoff, machines-status-browser and prd-truth-browser scripts under scripts/test with pnpm exec tsx. The browser fixtures use synthetic data and intercept dispatch requests. They do not launch paid work.
