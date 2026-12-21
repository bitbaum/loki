# Cloud vs Local Workflows

---
created_date: 2026-05-21
last_modified_date: 2026-12-21
last_modified_summary: Start another session mints a new lane, the runner claims launch_agent even while an update is held, and the opening screen times out with a retry instead of waiting forever.
---

Loki is a **hybrid** product: the hosted web app (cloud control plane) owns auth, the database, and the UI. Agents run via the **builder** — the cloud service on Hetzner (box-runner) and/or the optional desktop app on your computer.

**Which builder runs a project is a stored decision, never a guess.** `pickDispatchChannel(project)` in `src/lib/execution-access.ts` reads the project only: a locus lock (a checkout that exists on one machine stays there; a checkout under the box clone root stays cloud), then the project's `builder_pref` ("Runs on" in Control → project profile), then the cloud floor (`DEFAULT_BUILDER_CHANNEL = "cloud"`). Runner presence and laptop power do not choose the builder. One narrow exception, `offlineFallbackChannel(project)`: a project that merely *prefers* this computer (no locus lock, cloneable repository) goes to the cloud builder when this computer is offline at dispatch time and the cloud is online — the chat says so (`reroutedFrom`), and the stored preference is untouched. Everything else that is offline queues the work visibly (`runnerConnected: false`); work already queued for a shut laptop has one tap to move it (`POST /api/control/reroute`, the Control hero's "Run it in the cloud"). A reroute stamps `reroutedAt` on the row, and the stall clock starts there, so the cloud is never blamed for the minutes the laptop ignored the work. Any other stall — work a connected builder is not picking up — has one tap too: "Stop waiting" (`POST /api/control/stop-waiting`) closes the stuck rows as failed dispatches, where Retry sends them again verbatim and Dismiss clears them. Every builder runs the agent in a PTY it owns (node-pty).

**Start another session** on the Terminal always mints a new lane (`project~` plus eight hex digits), never the project's own tab and never a stopped lane's id. The launch is a `launch_agent` command the runner claims even while an update hold is on: a person is waiting on the opening screen. That screen polls the command; if nobody claims it, or the runner refuses it, or the tool never opens the tab, it says which of those happened and offers Try again. An unclaimed launch is cancelled so it cannot start later as a session nobody is waiting for (`POST /api/control/commands/:id/cancel`).

**Cloud building is per account.** The founder builds on the box's own unit; any other account builds on the cloud only once the operator gives it a **private builder** (`users.private_builder`, System → Plans): its own Linux user, home, runner token and `loki-box-runner@<tenant>` unit, reconciled on the box from that flag (`scripts/hetzner/reconcile-tenants.sh`, `docs/architecture/private-builders.md`). The flag grants building, never the fleet's powers (`isFleetInfrastructureAllowed` stays the founder's). Everyone else runs through their own Loki Desktop on this computer (`src/lib/execution-access.ts`). Docs and UI must not pretend cloud building is universal.

User-facing copy lives in `src/config/executor-copy.ts`. Internal docs may still say Loki Desktop / box-runner.

> **Historical audit:** [user-flow-audit.md](./user-flow-audit.md) records a July 2026 snapshot. Its percentages and grades are not current product status.

> **Loki Desktop** = optional app on your computer. **box-runner** = the same engine headless on Hetzner. Together they are the **builder**.

## Quick start for new users

| Step | Where | Install required? |
|------|-------|-----------------|
| 1. Sign in (GitHub OAuth or email) | Browser | No |
| 2. Onboarding — username, optional first project | Browser | No |
| 3. **Go to Control** — explore, link GitHub repos, press Start building | Browser | No |
| 4. Use goals, projects metadata, prompts library, Loki, settings | Browser | No |
| 5. Connect Loki Desktop from `/download` if cloud execution is unavailable for your account | Desktop | Required for execution without eligible cloud access |

### Desktop setup (required without eligible cloud access)

Use this when you want agents to run on your machine instead of (or alongside) cloud workers:

1. **Download Loki Desktop** from [`/download`](https://loki.orangecat.ch/download) — same UI as the website, plus a background executor.
2. **Sign in** with the same Loki account (or paste an agent token from Settings).
3. **Install at least one supported agent CLI** — the desktop app can guide you.
4. **Launch at login** (Settings → Startup) so your machine stays connected.

Until a builder is online, Control **queues** dispatches. **Start building** also queues when offline. Git-backed projects can route to the **hosted worker** (Hermes PR mode) when no builder claims the job.

### Cloud builder (box-runner) — eligible accounts only

`loki-box-runner.service` is the shared Hetzner executor for **eligible** accounts (product-owner / allowlisted), not every signed-in user:

- **Enabled on boot**, `Restart=always` — intended to run 24/7 without a laptop.
- **Separate from `loki-app`** — web deploys restart the site, not agent PTYs; deploy still **syncs + restarts** box-runner code via `scripts/deploy-hetzner.sh`.
- **First install:** `bash scripts/hetzner/install-box-runner.sh`
- Control shows **Cloud builder online** when the bridge connection is live and the runner reports a `box-*` version.
- **Non-eligible accounts** get `cloud-builder-private` / `builder-required` from `resolveQueuedExecution` and must connect Loki Desktop locally.

The optional **desktop app** is the same queue on your computer. Eligible accounts may use both; each job goes to one claimant.

### Reliability

Loki Desktop embeds the `home/` orchestration library and owns execution end-to-end. The old standalone worker and terminal multiplexer are retired:

| Mechanism | What it does |
|-----------|----------------|
| **Long-poll claim** | Runner claims pending commands via `SELECT … FOR UPDATE SKIP LOCKED` so two runners never grab the same job |
| **Idempotent replay** | On restart the worker replays the JSONL log to rebuild which `runId`s already started; it refuses to double-fire |
| **Append-only event log** | `~/.loki/events.jsonl` is the single source of truth for crash recovery |
| **Connection-based presence** | Runner online/offline is the live bridge SSE connection, not a heartbeat (see `runner_presence`). Presence tells you whether queued work will run now; it never selects the builder |
| **Auto-continue pause** | `/tmp/loki-auto-continue-<project>` sentinel is applied by the runner; it controls continuation and does not route the project's builder. |

## Moving a session from this computer to the cloud

Added 2026-12-08 (`src/lib/continue-in-cloud.ts`). A project's session on this
computer has **Continue in the cloud**: in the phone's ⋮ menu, beside the
session on a wide screen, and as a bar the moment this computer stops answering
or goes offline. When the computer is connected, its agent is asked to commit
everything to `loki/continue/<tab>-<utc>`, push it, and write the hand-off in
the last commit's message. At the same time the cloud builder starts a new
session for the project that waits up to ten minutes for that branch, then goes
on from the hand-off. With the computer already off, the cloud starts from the
newest pushed work and the conversation Loki remembers. A project whose files
exist only on this computer (no git repository) says so instead of moving.

Every wait on a builder now ends (`src/lib/terminal-wait.ts`): slow after 6 s,
over after 20 s, with who is not answering and the way on (cloud, try again,
my sessions). A session pane that never connects says "not responding" after
15 s.

## From another computer

Presence is one row per **account**, so “This computer” means the one machine
where this account’s Loki Desktop is connected — not the device reading the
page. Open Loki on a second computer and every builder sentence is still about
the first one.

What follows from that, and what the product now does (2026-10-12, after the
owner was sent to download Loki Desktop on a second Mac while the account’s
cloud builder sat online):

- **An account that has the cloud builder needs no install, anywhere.** The
  way forward for such an account is “Run it in the cloud” (the dispatch
  card under a Loki message, the Control hero) or “Use the cloud builder”
  (the empty terminal). The SSOT is `src/lib/builder-way-forward.ts`; the
  download is offered only when the cloud is private for the account.
- **Work queued for a shut laptop moves with one tap.** `POST
  /api/control/reroute` retargets the unclaimed row to the cloud when the
  project can be cloned there; the stored preference is untouched.
- **A project whose files exist only on one machine waits for that machine.**
  That is the locus lock, and it is correct — there is nowhere else for the
  work to go. Give the project a cloneable repository to free it.
- **The desktop app is for one thing:** an agent that must touch files or
  tools on a particular computer of yours. It is never the way to use Loki
  from a different computer.

## Component roles (builder vs web app)

| Component | Runs where | Responsibility |
|-----------|------------|----------------|
| **Web app** | Hosted Hetzner box (`loki-app`) or local dev | Auth, Postgres, Control/Loki UI, command queue — **control plane only on prod** (`RUNTIME_AVAILABLE` unset) |
| **box-runner** | Hetzner box (`loki-box-runner.service`) | Eligible-account cloud builder: polls queue, owned PTY agents, session stream for Terminal → Cloud builder |
| **Loki Desktop** | Optional — operator's computer (Electron) | Runs project work on your computer; Terminal → Your computer |
| **Hosted runner (Hermes)** | Optional — per project, `builder_pref = hosted` (Control → profile → Runs on) | No PTY: the task goes straight to Hermes in its own clone on the box, on the providers the box has keys for (Copilot, Gemini, Groq); every task ends in a pull request and the tracked run closes with it, so the outcome reaches the thread that asked. Needs no Claude credential — the unattended path when the box builder has none. |
| **Hermes runner** | Hetzner sandbox | PR-mode offline dispatches when no builder claims |
| **`home/` library** | Embedded in desktop runner | Local JSONL event loop; see `home/README.md` |

**Production control flow:** Browser → API → Postgres queue → eligible cloud builder or Loki Desktop → owned PTY → agent CLI. Terminal session filtering does not change a project's `Runs on` setting; a direct start action names its builder and does not silently rewrite that setting.

Priority stack: `docs/architecture/priority-plan-2026-H2.md`.

## Workflow matrix

### Works in browser only (no local install)

| Workflow | Notes |
|----------|-------|
| Sign-in, onboarding, profile, team invites | GitHub repo picker needs GitHub OAuth |
| Goals, commitments, captures, prompts browse | Full CRUD |
| Projects (metadata, inline edit) | No live git/CI without local runtime |
| Weather (Today) | Open-Meteo on cloud |
| Ask Loki (`/loki`) — chat | Needs `GROQ_API_KEY` and/or local openclaw |
| Ask Loki — **dispatch** ("move forward", "code review for …") | Same builder queue as Control; runs when cloud or desktop builder is online (queues if offline) |
| Agent token minting | Settings creates the token; the hosted installer connects your machine |
| Schedule prompt job (Prompts → Schedule) | Stored in Postgres per user; **execution** still needs local openclaw |
| Private zone (People, Money, Habits, Events) | PIN enforced server-side when `PRIVATE_ZONE_PIN_HASH` is set |

### Execution and machine-dependent tools

| Workflow | Local dependency |
|----------|------------------|
| Agent dispatch (Control) | Authorized cloud builder or connected Loki Desktop + supported agent CLI |
| Live agent-terminal list on Control (cloud) | Each runner pushes its owned-PTY tabs as `openTabs` → `runtime_snapshots` (one row per channel) |
| Project orchestration (cloud queues; runner executes) | Authorized builder and project worker session |
| Agent selection | Project `agentPref`, adapter capabilities and builder availability; do not infer support from terminal labels |
| Bootstrap with AI, AI brief | Local `claude` CLI |
| Git sync / commit from Control | Local git |
| Calendar (Today) | Local `gog` |
| GitHub CI on Projects | Local `gh` |
| System stats (mem/disk/uptime) | Local shell |
| Voice transcription (default) | Loki Desktop + ffmpeg + Whisper; or Groq in cloud |
| Run cron job now | Local openclaw |
| Auto-continue pause from web (cloud) | Queued `auto_continue` command → runner writes `/tmp` sentinel |
| Push notifications (agent ready) | Browser subscribe + VAPID on server; `/api/push/notify` |
| **Terminal session view** | `/terminal` streams the selected builder-owned PTY and accepts live input. |
| **Plain shell** | A connected builder (cloud, or Loki Desktop), the operator account, a PIN set in Settings → Privacy. |

### Terminal page (`/terminal`)

Two session sources behind one view (toggle **Cloud builder** | **Your computer**). This selector filters the sessions shown; it is not the project execution setting:

| Source | Substrate | When to use |
|--------|-----------|-------------|
| **Cloud builder** | Agent PTYs on Hetzner (box-runner) | Eligible accounts only — project dispatches run here when `Runs on` is set to cloud and the builder is online |
| **Your computer** | Loki Desktop-owned agent PTYs on your computer | Live view of sessions on the connected machine |

Loki and Control do **not** connect to Terminal directly. They enqueue commands; the configured builder starts/injects into the agent CLI; Terminal is the watch surface (`source=cloud` or `source=machine`).

**Your computer** lists the owned PTYs Loki Desktop reported through runtime state and streams the selected session. **Cloud builder** lists sessions owned by the hosted runner.

### Plain shell (Terminal → Plain shell)

A real bash login shell on a builder with **no project and no agent**, for the
operator's own commands. It is another kind of session on the same transport
(queue to open, peek-stream to read, the bridge's rawkey lane to type), spawned
by the builder — never by the web app. Operator-only, behind the PIN with a
10-minute idle lock, audited (no content), rate-limited, and never offered by a
tenant's or sealed builder. On the cloud builder it runs in the runner's own
sandbox (no `sudo`, other apps' directories hidden, no secrets in its
environment). Threat model and what it does not do: `docs/architecture/plain-shell.md`.

### Browser (Terminal → Browser)

A third view of a session, beside Chat and Terminal: the screen of the account's
bot browser (`lib/bot-browser`, the one Cat Bot and Loki's agents drive), live.
Watch an agent use it, take over with a tap (the agent is paused and blind
until you hand back), and it closes itself when idle. Agents drive it with
their token through `POST /api/browser/step`. Design and limits:
`docs/architecture/screen.md`.

### Environment-gated (optional features)

| Feature | Env vars |
|---------|----------|
| Email verification / password reset | `RESEND_API_KEY` |
| Ivy / strategist Groq fallback | `GROQ_API_KEY` |
| Paid-tier checkout (OrangeCat BTC rail) | `ORANGECAT_PAY_URL_PERSONAL`, `ORANGECAT_PAY_URL_PRO`, `ORANGECAT_PAY_URL_TEAM`, and `LOKI_PAYMENTS_OPEN=1` (off until the company is registered; plans are reserved meanwhile) |
| Cron Telegram delivery | `TELEGRAM_CHAT_ID` (optional; jobs save without it) |
| Private zone PIN | `PRIVATE_ZONE_PIN_HASH` |
| Scheduled cron janitors (run on the box) | `CRON_SECRET` |
| Web Push (agent-ready notifications) | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY` |

## Architecture sketch

```
 Browser (loki.orangecat.ch or localhost:3000)
   │  auth, DB, UI, command queue, dispatch gates
   ▼
 PostgreSQL (pending_commands, runtime_snapshots, runner_presence, …)
   ▲
   │  long-poll claim (SKIP LOCKED) + push runtime state
 Loki Desktop  (embeds home/ watcher)
   │  inject → owned PTYs → agent CLIs
   ▼
 Your projects on disk
```

## Related docs

- `AGENTS.md` — engineering conventions
- `docs/infrastructure/postgres-portability.md` — vendor-neutral DB env vars, dump/restore, future Oracle/Hetzner migration
- [The Database Kill Switch](/thoughts/the-database-kill-switch-neon-oracle-and-the-studio-stack) — postmortem, egress, Neon vs Oracle vs Hetzner
- `home/README.md` — the local Bridge + Worker library embedded in Loki Desktop (the standalone Brain on `:3001` was retired)
- `docs/debt-reduction-roadmap.md` — orchestration consolidation plan
