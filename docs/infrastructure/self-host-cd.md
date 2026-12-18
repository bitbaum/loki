# Continuous deployment for self-hosted apps

Every app on bitbaum deploys through **one** pipeline:
`.github/workflows/selfhost-deploy.yml` in this repo, called by a small shim in
each app repo.

## Why it exists

Before this, `scripts/hetzner/install-push-deploy.sh` installed a **local
pre-push hook** — so a deploy only happened when someone pushed *from the
laptop that had the hook*. Anything merged on GitHub (which is how PRs land)
never reached the box. That is how `aoz-begleitung` sat with merged fixes and a
five-month-old production build: CI was green, main was correct, and nothing
had ever shipped it.

The hook is still useful for iterating from the laptop. It is no longer the
only path to production.

## The pipeline

```
CI completes green on the default branch
  └─ workflow_run deploy handoff carries exact CI SHA
     └─ confirm/supersede check (no waiting loop)    ci-gate.sh
        └─ pull the app's runtime .env from the box  box stays the env SSOT
        └─ install (npm/pnpm, per lockfile) + build
           + rsync + atomic swap                    deploy.sh
           └─ localhost health check                deploy.sh (auto-rollback)
              └─ public https check                 through Caddy/TLS/DNS
```

Two properties worth keeping:

- **The box owns prod env.** The runner pulls `/opt/<app>/shared/.env` (or the
  legacy `/opt/<app>/app/.env`) over SSH at deploy time. Prod secrets are not
  copied into a dozen GitHub secret stores, and changing one is a single
  box-side edit.
- **A missing deploy key fails the job.** It does not "skip with a notice" — a
  deploy that quietly does nothing while reporting green is the failure this
  pipeline was built to end.

## Adding an app

1. Make sure the app has a row in `scripts/hetzner/apps.conf` — that file is the
   SSOT for its port, domain, app directory and database.

2. Add the deploy key to the app repo (one secret, nothing else):

   ```bash
   gh secret set HETZNER_SSH_PRIVATE_KEY -R bitbaum/<repo> < ~/.ssh/loki_ci_deploy
   ```

3. Commit this shim to the app repo as `.github/workflows/deploy.yml`. Prefer
   `workflow_run` after the repo's CI workflow succeeds, pass the originating
   `head_sha` as `git-ref`, and keep `workflow_dispatch` for manual recovery. The
   shared workflow accepts `git-ref` so the build and deploy use that exact CI
   commit. See the Heidi and AOZ app shims for examples. For a repo without CI,
   a direct push trigger remains supported but the reusable workflow must gate it.

   Example for a repo whose CI workflow is named `CI`:

   ```yaml
   name: Deploy

   on:
     workflow_dispatch: {}
     workflow_run:
       workflows: [CI]
       types: [completed]
       branches: [main]      # use master where that is the default branch

   jobs:
     deploy:
       if: github.event_name == 'workflow_dispatch' || (github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event != 'pull_request')
       uses: bitbaum/loki/.github/workflows/selfhost-deploy.yml@main
       with:
         app: <apps.conf key>
         git-ref: ${{ github.event.workflow_run.head_sha }}
       secrets:
         HETZNER_SSH_PRIVATE_KEY: ${{ secrets.HETZNER_SSH_PRIVATE_KEY }}
   ```

   Use an explicit secret mapping (not `secrets: inherit`). Inherit only works
   inside the same GitHub org; kickoff repos under a personal account
   (e.g. `catomean/…`) calling `bitbaum/loki` would otherwise fail with
   "Secret HETZNER_SSH_PRIVATE_KEY is required, but not provided while calling."

   Optional inputs: `git-ref` (exact app commit; used by workflow_run callers), `node-version` (fallback `24` when the repo has no
   `.nvmrc`), `install-flags` (e.g. `--legacy-peer-deps`), and
   `package-manager` to override lockfile detection (`npm | pnpm | yarn`).

The app repo's name and the `apps.conf` key often differ — `revamp-info` on the
box is served from the `hirnli` repo, `datacat-web` from `datacat`. The shim's
`app:` value is always the **apps.conf key**.

## Giving a site its own domain

A registered site can move from `<slug>.orangecat.ch` to a domain its owner
bought, with the free address forwarding there. See
[custom-domains.md](custom-domains.md).

## Sites that sleep when idle

Sites that are not live yet start on their first request and stop after 15
idle minutes. See [sleep-when-idle.md](sleep-when-idle.md).

## When a deploy fails

| Symptom | Meaning |
|---|---|
| `CI is not green for <sha> — deploy blocked` | Working as designed. Fix CI; the next push deploys. |
| `commit superseded` (job succeeds, nothing deployed) | A newer push is already deploying. Expected. |
| `no runtime .env found on the box` | The app has never been deployed, or `/opt/<app>` was renamed. |
| `DEPLOY UNHEALTHY — rolling back` | The new release failed its health check; prod is back on the previous release. Read `journalctl -u <app>-app -n 50`. |
| `https://<domain> returned <code> after the deploy` | The service is up but the public path is not — look at Caddy, not the app. |

## Loki kickoff (existing repo → CD)

`scripts/hetzner/new-site.sh` scaffolds a **new** site from `scripts/site-template`,
which is bitbaum/fleet `templates/app` (the fleet starter) pinned to a fleet
commit — change it in fleet, then `scripts/templates/sync-starter.sh`; CI proves
the copy is exact. Loki **Make it happen** with the Next.js starter seeds the
SAME app (minus its workflows) into a new repo via
`/api/projects/[id]/provision`. Both paths give the site its database and
auth/seal secrets on the box (`scripts/hetzner/provision-db-on-box.sh`). To
put a kickoff repo on the same CD path:

1. Kickoff calls `POST /api/projects/[id]/register-cd` after provision.
2. That seeds `.github/workflows/deploy.yml` (when missing) and, on the studio
   box (register script + deploy key present, eligible account), runs:

   ```bash
   bash scripts/hetzner/register-site.sh <slug> --repo <owner>/<name> --title '…'
   ```

3. On success it writes `user_projects.live_url` and the `production_url` attr.
   When auto-register cannot run, the API returns that same command as the
   single next step — never a fake "site ready" with no URL.

`register-site.sh` is the CD half of `new-site.sh` without scaffolding: apps.conf
row, deploy secret, sync-infra. Prefer it over a parallel host.

### The first admin of a new site

bitbaum/fleet `AGENTS.md`, "The back office", rule 2: the first admin is named
when the product is deployed, as the OrangeCat identity of the person it is
for. On the auto-register path Loki does that:

- `registerProjectSiteCd` (`src/lib/site-cd-register.ts`) reads the project
  owner's OrangeCat subject from their `accounts` row (`provider = orangecat`,
  `getOrangeCatSubject`) and passes it to `register-site.sh` as
  `--first-admin <subject>`. No linked OrangeCat account: one log line, no
  flag, and the site is registered as before.
- `register-site.sh` calls `scripts/hetzner/first-admin-on-box.sh` only in the
  run that CREATES `/opt/<slug>/shared/.env`. A site whose env already exists
  (every site registered before, and every re-run) is not touched.
- `first-admin-on-box.sh` appends `OWNER_ACTOR_IDS=<subject>` when the file has
  no `OWNER_ACTOR_IDS` line of any kind, and otherwise changes nothing.
- The subject must match `^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$` (a uuid passes) in
  `src/lib/site-cd.ts` and again in both scripts. It is never printed, and it
  is not part of the command shown to a person when auto-register cannot run.

`OWNER_ACTOR_IDS` is the variable heidi's owner gate already reads
(`heidi: lib/domain/owner/gate.ts`). A product has to read it for the line to
mean anything: the fleet starter (`scripts/site-template`) has no back office
and does not, so for a starter site it is an unused line in the env.
`new-site.sh` (the operator's own scaffold) names nobody. Tests:
`scripts/hetzner/test-first-admin.sh` and `scripts/test/site-cd.ts`.

## Registering an existing repository from GitHub

`.github/workflows/register-site.yml` is `register-site.sh` without a laptop
and without Loki's project record, for a repository whose row is already on
main (the row is the port and the host, so it is reviewed in a pull request
first):

```bash
gh workflow run register-site.yml -R bitbaum/loki -f slug=<apps.conf key> -f repo=bitbaum/<name>
```

It makes the repository a deploy key of its own on the box
(`~/.ssh/<slug>_ci_deploy`, authorised for `ubuntu`), runs this commit's
`register-site.sh <slug> --repo <repo> --no-deploy` there as `ubuntu` (runtime
env, `HETZNER_SSH_PRIVATE_KEY` and `HETZNER_IP` on the repository, `deploy.yml`
when missing, sync-infra), starts the repository's `deploy.yml` once when the
site has no release yet, and is green only when
`https://<host>/api/health` answers. A second run changes nothing.

The box's GitHub login must be allowed to write the repository's Actions
secrets and variables. When it is not (`register-site.sh` prints gh's own
answer), someone who administers the repository makes the key pair, stores the
private half as `HETZNER_SSH_PRIVATE_KEY` and the box address as `HETZNER_IP`,
and passes the public half as `-f deploy_key_pub="$(cat k.pub)"`: the workflow
authorises it on the box and runs `register-site.sh --ci-preset`, which leaves
both alone. The commands are in the workflow's header.

It does not make the repository deploy on every merge: that is the
repository's own `deploy.yml` trigger, or the forge's deploy (`forge-ops`).

## Auto-register on the studio box

`POST /api/projects/[id]/register-cd` (also called from **Make it happen** after
provision) runs `scripts/hetzner/register-site.sh` **in-process** when all of:

1. **Eligible account** — `users.is_default` (`isFleetInfrastructureAllowed`;
   studio CD is the fleet's, not any private builder's).
2. **Script present** — resolved in order: `LOKI_REGISTER_SITE_SCRIPT`,
   `$LOKI_REPO_ROOT/scripts/hetzner/register-site.sh`,
   `$LOKI_BOX_DEV_ROOT/loki/...` (default durable root
   `/home/ubuntu/dev` on the box), `process.cwd()/scripts/...`, then
   `/opt/loki/app/scripts/hetzner/register-site.sh`.
3. **Deploy key readable** — `DEPLOY_KEY_PATH` or
   `/home/ubuntu/.ssh/loki_ci_deploy` (the same key `new-site.sh` pipes
   into `gh secret set HETZNER_SSH_PRIVATE_KEY`). The production app runs as
   `User=ubuntu`; a key that only exists on a laptop will make auto-register
   return command-only with an explicit **missing-key** reason.
4. **Not disabled** — unset `LOKI_SITE_CD_AUTO` (or anything other than
   `0`).

When any gate fails, the API returns `command` **and** `reason` / `gate` — the
kickoff UI must show the reason (not only the bash line). Use **Register site**
on the project header to retry (`register-cd` is idempotent once `liveUrl` is
set).

### One-time box setup (Cato / loki.orangecat.ch)

```bash
# On the studio box, as ubuntu — durable checkout + deploy key
test -f /home/ubuntu/dev/loki/scripts/hetzner/apps.conf
install -m 600 /path/to/loki_ci_deploy /home/ubuntu/.ssh/loki_ci_deploy

# Optional explicit env in /opt/loki/app/.env (EnvironmentFile):
# LOKI_REPO_ROOT=/home/ubuntu/dev/loki
# LOKI_BOX_DEV_ROOT=/home/ubuntu/dev
# DEPLOY_KEY_PATH=/home/ubuntu/.ssh/loki_ci_deploy
```

Keep `/home/ubuntu/dev/loki` on `main` so `apps.conf` edits survive the
next `/opt/loki/app` release swap. `liveUrl` is written only after
`register-site.sh` exits 0 — never faked.
