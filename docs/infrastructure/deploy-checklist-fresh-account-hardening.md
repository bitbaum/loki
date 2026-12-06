# Deploy checklist: fresh-account hardening (DLE-24)

What must be true on the box **before** the DLE-24 branch goes live. This
release does not reopen sign-ups: `LOKI_SIGNUPS_OPEN` stays unset, and
reopening is a separate, later step (live walk + Skif's GO).

## Environment (box app env)

| Variable | Value | Why |
| --- | --- | --- |
| `LOKI_OPERATOR_USER_ID` | the operator's `users.id` (uuid) | `src/lib/auth/operator.ts`. Every operator-only power asks this id; `users.is_default` no longer grants anything. **Unset ⇒ nobody is the operator, the owner included** — the box builder, org repos, System, plan grants and invitations all switch off. `LOKI_OPS_USER_ID` is read as a fallback; if both are set they must be equal or nobody is the operator. |
| `LOKI_SIGNUPS_OPEN` | leave **unset** | Unchanged by this release. |

Read the id without printing anything else:

```bash
ssh ubuntu@167.233.22.31 "sudo -u postgres psql loki -At -c \"select id from users where is_default\""
```

## Migrations (apply in order, as the app role owns its tables)

Written as files only; never applied by this branch.

- `drizzle/0142_waitlist.sql`, `drizzle/0143_action_rate_limits.sql` (from the
  6 Dec hotfix, if not yet applied)
- `drizzle/0144_signup_invites.sql` — invitations keep a SHA-256 of the token
  only; every pending legacy invitation is revoked (the operator re-invites
  by address from Settings → Team)
- `drizzle/0145_loki_key_reservations.sql` — the reservations that hold the
  ONE monthly cap on Loki's own key (CHF 10 in total: welcome, plan and the
  operator's runs; `src/config/welcome-changes.ts`). Runs already recorded
  this month on a Loki engine still count.

No migration for IPs: `auth_sessions.ip_address` (0130) and
`shell_audit_events.ip` already exist; this release starts filling the first.

## After deploy

- Sign in as the operator: System page shows the server sections; Control can
  start a cloud build.
- Sign in as any other account: no System server sections, no org repo create.
