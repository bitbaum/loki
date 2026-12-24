# Deploy checklist: fresh-account hardening (DLE-24)

What must be true on the box **before** the DLE-24 branch goes live. This
release does not reopen sign-ups: `LOKI_SIGNUPS_OPEN` stays unset, and
reopening is a separate, later step (live walk + Skif's GO).

**How the door is opened.** The `Loki switches` workflow
(`.github/workflows/loki-switches.yml`, `scripts/hetzner/loki-switches.sh`):
`show` reads the switch and the names an open door relies on (names only,
never values); `open signups` writes `LOKI_SIGNUPS_OPEN=true` to the box's app
env and restarts the app; `close signups` removes the line. The run is the
record of who opened it and when.

Since R16 the owner also has a switch in Business › People. Once it was used,
its answer wins and the workflow changes nothing; each use is written down.

## Environment (box app env)

| Variable | Value | Why |
| --- | --- | --- |
| `LOKI_OPERATOR_USER_ID` | the operator's `users.id` (uuid) | `src/lib/auth/operator.ts`. Every operator-only power asks this id; `users.is_default` no longer grants anything. **Unset ⇒ nobody is the operator, the owner included** — the box builder, org repos, System, plan grants and invitations all switch off. `LOKI_OPS_USER_ID` is read as a fallback; if both are set they must be equal or nobody is the operator. |
| `LOKI_SIGNUPS_OPEN` | leave **unset** | Unchanged by this release. |

Read the id without printing anything else:

```bash
ssh ubuntu@167.233.22.31 "sudo -u postgres psql loki -At -c \"select id from users where is_default\""
```

## Before anything else: back up the database

**0144 is not additive.** It drops `invitations.token` and revokes every
pending legacy invitation. Take a dump of at least `invitations` (better: the
whole `loki` database) before applying it:

```bash
ssh ubuntu@167.233.22.31 "sudo -u postgres pg_dump -Fc -t invitations loki > ~/invitations-pre-0144.dump"
```

## Migrations (apply in order, as the app role owns its tables)

Written as files only; never applied by this branch to any real database.
Proven on a scratch copy of the `next` schema (logs:
`~/.loki/briefs/dle24r/logs/`).

- `drizzle/0142_waitlist.sql`, `drizzle/0143_action_rate_limits.sql` (from the
  6 Dec hotfix, if not yet applied)
- `drizzle/0144_signup_invites.sql` — invitations keep a SHA-256 of the token
  only; every pending legacy invitation is revoked (the operator re-invites
  by address from Settings → Team). Also adds `invited_email`, `rebound_at`,
  `pending_email`, `pending_email_at` (all nullable): one rebind per invite,
  only to a provider-verified address recorded server-side, the original
  address kept (round 3, S7)
- `drizzle/0145_loki_key_reservations.sql` — the reservations that hold the
  ONE monthly cap on Loki's own key (CHF 8 in total at CHF 1 per USD: plan
  builds and the operator's runs; welcome builds run on free models since
  23 Dec 2026 and cannot spend; `src/config/welcome-changes.ts`). Purely
  additive. Runs already recorded this month on a Loki engine still count.

**Welcome builds on free models** need `OPENROUTER_FREE_BUILD_KEY` in the app's
env: an OpenRouter key made with a **credit limit of 0**. Loki asks OpenRouter
for that limit and hands the key to no builder unless it is exactly 0. Unset, or
any other limit, and no welcome build starts: people build on their own key. The
models are the free ones in `LOKI_OPENROUTER_MODELS` (else the list in
`@bitbaum/ai-kit`). Before announcing it, run one build: OpenRouter's docs do not
say whether a key with limit 0 may call free models.

No migration for IPs: `auth_sessions.ip_address` (0130) and
`shell_audit_events.ip` already exist; this release starts filling the first.
A daily timer (`purge-retention`, 04:55, installed by
`scripts/install-hetzner-crons.sh` with the others) clears both after 90 days.
**Re-run `scripts/install-hetzner-crons.sh` on the box after deploy**, or the
timer is never scheduled.

## Outside the box

- A **hard monthly spend limit** on the Anthropic workspace of Loki's own key
  (console, free). **Mandatory**, and checked before the first non-operator
  run. The in-app cap counts self-reported usage (a tenant's run now never
  settles below its USD 2 reserve, round 3 C1, but the numbers are still the
  tenant's own); the provider limit is the only true backstop.

## After deploy

- The operator sets a PIN once (Settings → Privacy). No account is forced to;
  a person with no PIN uses the private zone normally. A session opened with
  an agent token and the demo account never open it.
- Walk at 390×844 and 1280×800, before `LOKI_SIGNUPS_OPEN` is ever touched:
  - an invite opened, then its sign-in link opened in a SECOND browser (no
    invite cookie there): the account is made;
  - GitHub with an email different from the invited one: the confirm step
    (it names the GitHub address, which must be verified on GitHub), then the
    account; a second try to rebind the same invite is refused;
  - the address bar reads `/invite` once the invite page has loaded, and a
    reload there still shows the form;
  - the demo's private-zone pages (people, money, memory): "closed";
  - a person with no PIN: the private zone works.

- Sign in as the operator: System page shows the server sections; Control can
  start a cloud build.
- Sign in as any other account: no System server sections, no org repo create.
