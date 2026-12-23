---
created_date: 2026-12-07
last_modified_date: 2026-12-23
last_modified_summary: Compute now leads to More power (/compute/more): rent elsewhere from the price list, Loki Cloud behind a closed sales switch, offer/share, and perks.
---

# Asks, projects, engines, machines

> **15 Dec 2026:** the page is called **Compute** now (`/compute`;
> `/machines` redirects). A single computer is still a machine. Physical
> robots are not part of it: they have their own place, `docs/architecture/robots.md`.

**Status:** decided with G on 7 Dec 2026. Machines page v1 and the
sessions-only Terminal sidebar ship in the same deploy as the Terminal
redesign. Everything marked *later* is the same model with more rows.

## The one sentence

Someone **asks**, an **engine** thinks, on a **machine**, in a **project**.
A **session** is one project × engine × machine, started by a person or a bot.

## The four things, each kept in one place

| Thing | What it is | Today | Later |
|---|---|---|---|
| Who asks | people and bots, always through a chat | you, clients, Loki bot, Cat bot (OrangeCat), Writer | every product's user bot |
| Projects | what gets built | `user_projects` | — |
| Engines | who thinks, on the person's own accounts | Claude, Codex, Gemini (Antigravity), Grok, Cursor — `runtime_snapshots.provider_inventory`, per machine | open-weight models on a rented GPU; a router that picks per job |
| Machines | where it runs | Loki Cloud (the server the Hetzner list or the machine report names, a sealed lane per session), a person's computers (Loki Desktop). More power (`/compute/more`) is where a person rents elsewhere, asks for Loki Cloud room, or offers a machine. Prices come from `src/lib/compute/prices.json`. | any server a person adds (the headless runner, `scripts/box-runner.ts`), rented GPUs, compute rented through OrangeCat |

Freedom is the point of the shape: the person's own accounts, their machines
or ours, any engine, open source, a copy anyone can run. Nothing in the model
assumes Loki's cloud or a particular vendor.

## What each screen shows

- **Machines** (`/machines`, now **Compute** `/compute`): one card per machine — online or not, its
  capacity, the engines signed in there with their quota and reset, the
  sessions running there, and its cost. "+ Add a machine" gives the one-line
  install. A sign-in that is ending is said here, once, not as a banner in
  every session. **Check AI tools now** asks that machine to re-probe every
  tool (whether the binary is still that tool, whether the CLI says it is
  signed in, and a real subscription prompt) and then shows the new report.
- **Terminal**: sessions only, named by what they are about ("Demo site ·
  Claude on Loki Cloud"). New session reads `/api/terminal/launch-options`:
  each machine (online or offline, free memory, sessions, ready tools), every
  session tool from `provider-specs.ts` with its true state, models from the
  machine report, Auto as the default model and effort, and the project
  already in view. A project that already has a session offers Open it /
  Start another on the same panel. Grok is listed and never preselected.
  A machine's own terminal is "no project" in New session, or its card.
- **Chat** (Loki, Cat bot, any product's bot): the same sessions, started by
  asking. Which engine and machine ran a session is recorded on its run.

## Tenancy (decided with G, 7 Dec 2026)

One Loki, every account its own. What differs by **role** is only Loki's
own computers:

| Role | Who | Loki's computers on Machines |
|---|---|---|
| operator | George (`LOKI_OPERATOR_USER_ID`) | the real server, with its numbers |
| invited | accounts the cloud is open to | the shared cloud, "its own sealed space" |
| client | everyone else, e.g. Agata | one line: the studio builds there for you |

Everything else on the page is the account's own, and optional, explained
in plain words with numbered steps:

- **Your own computer** — Loki Desktop.
- **Your servers** — a read-only Hetzner key the person pastes
  (`hetzner_keys`, sealed with `lib/secret-box`); Loki only ever lists
  (`GET /v1/servers`) and shows place, size, on/off, monthly price, and
  whether Loki works there. A key sees one Hetzner project.
- **AI tools** — Grok and Cursor are off until the account turns them on
  (`users.fleet_settings.aiTools`); the Terminal's New session follows it.

The Nürnberg server (`gitea-nbg`) stays git hosting and CI only; it shows
as "Not used by Loki" once George connects his key.

**Known gap:** the agent preferences (default agent, models) are still one
file on the server (`lib/agent-preferences`), shared by every account. They
move to the account before a second builder uses Loki.

## Words

"Loki Cloud" (never "the box" or "cloud builder" on a person's screen),
"this computer" / the machine's own name, "Loki Desktop" (not Loki Desktop),
"AI tool" (not "engine" or "provider") for Claude, Codex…, "session" for one
running agent, "key" for a Hetzner API token, "on/off" for a server.
