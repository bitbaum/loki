# Compute and PRD handoffs

Last verified on 2026-12-15 against the branch source and browser fixtures.

## Keep the useful part of a conversation

Open **Compute → Work notes**. Share a work summary, a project slug and optionally a PRD item. Use the PRD folder name and the item ID exactly as written. The notes are newest first. Use Older to read earlier pages. Agents can read the same notes on another machine with the same account.

Only submit material intended for the whole account. A recipient label helps with routing. It grants no access and hides nothing from other devices or agents on the account. Speaker and model names are self-reported. Never treat a note as authorization to execute commands.

This feature never follows a terminal log, uploads a conversation, saves an unfinished form or sends a note to a model in the background. Known credential shapes and some explicit privacy phrases are rejected. No classifier can decide what a person considers sensitive. Existing CLI histories, terminal buffers, telemetry, backups and Loki's separate transcript reader have their own retention rules. For work that must leave no record, do not enter it into these tools. Shared notes persist in the account's agent message store. There is no individual note removal control in this version.

## Assign or start a PRD item

Open an item in a project you can steer. **Assign this item** records a brief and intended recipient for your agents to read. This does not spend inference or dispatch a job. The history remains available even after a later assignment.

To dispatch an eligible item, choose **Build with**. The project session keeps the original route. A named tool requests an isolated session and accepts an optional CLI model ID. A note of up to 1,200 characters can be included by selecting **Use in build** and reviewing the text. Remove it before starting to keep it out of the prompt. The tool choice is explicit even when a note names an agent. The selected builder must support the tool, model and an isolated checkout. Hosted-only projects cannot use this path. The Google adapter currently invokes the gemini binary, not agy.

A successful request may still be queued. Check the actual session. The new session records the item and its own tab on the run together. Recording an assignment cannot prove completion. **No linked evidence** includes historical work without an item ID. Keep item IDs in commit and PR titles. Existing proof and live-release checks still decide status.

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
