# Set up Loki for an AI agent

These are Loki's own instructions for connecting an AI coding agent to a person's
Loki account. Loki holds their software projects, the agents that work on them,
their calendar, and a queue of actions waiting for their approval.

You, the agent, run the commands in the section for your own tool. The person
does one thing: sign in, in their browser.

Before you start:

- The person needs a Loki account, and must have signed in once with OrangeCat at
  https://loki.orangecat.ch/sign-in. If they have not, ask them to do that first.
- Never ask the person to paste a password or a token into the chat.
- If Loki is already connected, stop and say so. In Claude Code, `claude mcp list`
  shows it as `claude.ai Loki` (connected through claude.ai) or
  `plugin:loki:loki` (this plugin). Two connections only repeat every tool.

## Claude Code

Run both commands. They install the connection and two short skills together, so
do not also run `claude mcp add`.

```
claude plugin marketplace add https://loki.orangecat.ch/agent-setup/marketplace.json
claude plugin install loki@loki
```

Then tell the person to:

1. run `/reload-plugins` (or start a new session);
2. run `/mcp`, choose `plugin:loki:loki`, and sign in with OrangeCat in the browser.

## Codex

```
codex mcp add loki --url https://loki.orangecat.ch/api/mcp
codex mcp login loki
```

## Cursor

Add this to `~/.cursor/mcp.json` under `"mcpServers"`, and keep what is already there:

```json
"loki": { "url": "https://loki.orangecat.ch/api/mcp" }
```

Cursor opens the sign-in by itself.

## claude.ai and ChatGPT

These are set up by the person, not by you: they add a custom connector with the
address `https://loki.orangecat.ch/api/mcp` in the app's connector settings.

## Any other agent

Add a remote MCP server (streamable HTTP, OAuth) with the address
`https://loki.orangecat.ch/api/mcp`. Loki answers the first request with where to
sign in, and your tool can register itself there. No client ID is needed.

## What the person is agreeing to

OrangeCat's consent screen lists two permissions:

- `loki.chat`: read. Ask Loki questions, list projects, sessions and approvals.
- `loki.act`: act. Send work to a project's agent, propose calendar events, and
  approve or reject what is waiting in the queue. Approving carries it out.

Tell them this before they sign in.

## Check that it works

Once they have signed in, call `loki_projects`. It lists their projects. If it
answers that the account is not linked, they still need the one-time sign-in at
https://loki.orangecat.ch/sign-in. Say it is set up only after that call works.

## To remove it (Claude Code)

```
claude plugin uninstall loki@loki
claude plugin marketplace remove loki
```

---

This page: https://loki.orangecat.ch/agent-setup/prompt.md
Source: https://github.com/bitbaum/loki/tree/main/public/agent-setup
