#!/usr/bin/env bash
#
# Register an ALREADY-EXISTING GitHub repo for Hetzner CD.
#
#   register-site.sh <slug> --repo OWNER/NAME [--title "Name"]
#                     [--owner X] [--kind K] [--status S]
#                     [--plan P] [--price N]
#                     [--first-admin SUBJECT]
#                     [--no-deploy] [--ci-preset] [--dry-run]
#
# This is the CD half of new-site.sh without scaffolding a new repo.
# Loki kickoff / provision creates the GitHub repo (agent starters);
# this script does what Make it happen could not safely invent: apps.conf
# row, deploy secret, sync-infra, and (unless --no-deploy) first deploy.
#
# Idempotent: existing apps.conf row with the same slug (compatible repo path)
# succeeds — re-ensures deploy.yml + secret + sync-infra, prints live URL, does
# not fail as "already exists". deploy.yml is added/repaired when missing;
# secret set is overwrite-safe.
#
# --first-admin names the person the site is for, by their OrangeCat subject
# (bitbaum/fleet AGENTS.md, "The back office"). It is written to the runtime
# env only in the run that CREATES that env, and never over a line already
# there (first-admin-on-box.sh); on any later run the flag changes nothing.
#
# --ci-preset says the caller has already given the repository what its Deploy
# needs (the HETZNER_SSH_PRIVATE_KEY secret, its public half authorised on the
# box, and the HETZNER_IP variable): neither is written from here. For a host
# whose GitHub token may not write a repository's secrets and variables;
# .github/workflows/register-site.yml is the caller.
#
# Prints the live URL on success (and always ends with a summary block).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
source "$HERE/lib.sh"

SECRET_OK=0
SLUG=""; REPO_REF=""; TITLE=""; OWNER="bitbaum"; KIND="client-site"; STATUS="prospect"
DEPLOY=1; DRY=0; CI_PRESET=0
PLAN="-"; PRICE="-"
FIRST_ADMIN=""
BASE_DOMAIN="$SITES_BASE_DOMAIN"
# Prefer the durable studio checkout for apps.conf — writing the /opt release
# copy is lost on the next loki deploy.
FC_REPO="${LOKI_REPO_ROOT:-$DEV_ROOT/loki}"
if [ -f "$FC_REPO/scripts/hetzner/apps.conf" ]; then
  MANIFEST="$FC_REPO/scripts/hetzner/apps.conf"
  SYNC_INFRA="$HERE/sync-infra.sh"
  DEPLOY_SH="$HERE/deploy.sh"
else
  # Release /opt copy, or a checkout that only has the script beside apps.conf.
  # Prefer durable FC_REPO when present; never leave MANIFEST unset.
  MANIFEST="$HERE/apps.conf"
  SYNC_INFRA="$HERE/sync-infra.sh"
  DEPLOY_SH="$HERE/deploy.sh"
fi
[ -f "$MANIFEST" ] || { echo "✗ scripts/hetzner/apps.conf missing at $MANIFEST (set LOKI_REPO_ROOT to the durable loki checkout)" >&2; exit 1; }
# The register beside this script is the one main last shipped. The durable
# checkout can lag main (rows land there only on a pull nobody triggers) and
# main can lag the durable checkout (rows appended here reach main only when
# someone commits them). Ports are allocated and conflicts checked against
# BOTH, or a port main already gave away gets handed out again — velokiosk
# took 4024 on 2026-09-10 while diplodoctor was listening on it.
RELEASE_MANIFEST="$HERE/apps.conf"
registers() { printf '%s\n' "$MANIFEST"; [ "$RELEASE_MANIFEST" != "$MANIFEST" ] && [ -f "$RELEASE_MANIFEST" ] && printf '%s\n' "$RELEASE_MANIFEST"; return 0; }

while [ $# -gt 0 ]; do
  case "$1" in
    --repo)   REPO_REF="$2"; shift 2 ;;
    --title)  TITLE="$2"; shift 2 ;;
    --owner)  OWNER="$2"; shift 2 ;;
    --kind)   KIND="$2"; shift 2 ;;
    --status) STATUS="$2"; shift 2 ;;
    --plan)   PLAN="$2"; shift 2 ;;
    --price)  PRICE="$2"; shift 2 ;;
    --first-admin) FIRST_ADMIN="${2:-}"; shift 2 ;;
    --no-deploy) DEPLOY=0; shift ;;
    --ci-preset) CI_PRESET=1; shift ;;
    --dry-run) DRY=1; shift ;;
    -h|--help) sed -n '2,30p' "$0"; exit 0 ;;
    -*) echo "unknown flag: $1" >&2; exit 2 ;;
    *)  [ -z "$SLUG" ] && SLUG="$1" || { echo "unexpected arg: $1" >&2; exit 2; }; shift ;;
  esac
done

[ -n "$SLUG" ] || { echo "usage: register-site.sh <slug> --repo OWNER/NAME" >&2; exit 2; }
[ -n "$REPO_REF" ] || { echo "usage: register-site.sh <slug> --repo OWNER/NAME" >&2; exit 2; }
[ -n "$TITLE" ] || TITLE="$SLUG"
# Refused before anything is touched. The value is identity data, so the
# message does not repeat it. Same pattern as first-admin-on-box.sh.
if [ -n "$FIRST_ADMIN" ] && ! [[ "$FIRST_ADMIN" =~ ^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$ ]]; then
  echo "✗ --first-admin is not a plain account id (letters, digits, _ and -, 6 to 64)" >&2
  exit 2
fi
# Child tools must read the exact canonical register we update, even when the
# executable comes from the current release and the register is durable.
export MANIFEST
if [ "$DRY" != 1 ]; then
  exec 9>"${TMPDIR:-/tmp}/loki-register-site.lock"
  flock -w 60 -x 9 || { echo "ERROR: another registration is still running; retry shortly" >&2; exit 1; }
fi

case "$KIND" in
  client-app|client-site)
    if [ "$STATUS" = live ] && { [ "$PLAN" = "-" ] || [ "$PRICE" = "-" ]; }; then
      echo "✗ --status live on $KIND needs --plan and --price." >&2
      exit 2
    fi
    ;;
esac

say() { printf '  %s\n' "$*"; }
run() { if [ "$DRY" = 1 ]; then printf '  DRY  %s\n' "$*"; else eval "$@"; fi; }
# The register is a file in git; a row that exists only on this box is lost to
# the next clone and invisible to CI's uniqueness check. publish_register_row
# (lib.sh) sends it to main the way every other change gets there: a branch, a
# PR, the sweep. Best-effort — the site is registered here either way — but
# always announced. attach-domain.sh uses the same function to update a row.

# Normalize OWNER/NAME from a URL if needed.
if [[ "$REPO_REF" == https://github.com/* ]] || [[ "$REPO_REF" == git@github.com:* ]]; then
  REPO_REF=$(printf '%s' "$REPO_REF" | sed -E 's#^https://github.com/##; s#^git@github.com:##; s#\.git$##')
fi
GH_REPO="$REPO_REF"
[[ "$GH_REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || { echo "invalid GitHub repository" >&2; exit 2; }

echo "→ validating '$SLUG'"
[[ "$SLUG" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]] \
  || { echo "✗ slug must be lowercase letters, digits and hyphens, not starting or ending with one" >&2; exit 1; }

# Adopt main's register when every local row is already on main: the durable
# checkout is then a stale copy, not a holder of unpublished rows. If it does
# hold rows main lacks (a register PR still open), leave it — the allocation
# below reads both registers anyway.
FC_GIT="$(dirname "$(dirname "$(dirname "$MANIFEST")")")"
if [ "$DRY" != 1 ] && git -C "$FC_GIT" rev-parse --is-inside-work-tree >/dev/null 2>&1 \
   && git -C "$FC_GIT" fetch -q origin main 2>/dev/null; then
  # Keyed on the slug, not the full row: main edits plan/price columns of
  # existing rows, and a row-for-row comparison then reported "unpublished"
  # forever, so the durable checkout never followed main (2026-09-11).
  unpublished=$(comm -23 <(grep -v '^#' "$MANIFEST" | grep . | cut -d'|' -f1 | sort) \
                         <(git -C "$FC_GIT" show origin/main:scripts/hetzner/apps.conf 2>/dev/null | grep -v '^#' | grep . | cut -d'|' -f1 | sort))
  if [ -z "$unpublished" ]; then
    git -C "$FC_GIT" checkout -q -- scripts/hetzner/apps.conf 2>/dev/null || true
    if git -C "$FC_GIT" merge -q --ff-only origin/main 2>/dev/null; then
      say "durable register fast-forwarded to origin/main ($(git -C "$FC_GIT" rev-parse --short HEAD))"
    else
      say "durable register not fast-forwarded (local changes beyond the register) — allocating against both registers"
    fi
  else
    say "durable register holds $(printf '%s\n' "$unpublished" | grep -c .) row(s) not yet on main — keeping it"
  fi
fi

ALREADY=0
EXISTING_LINE=""
if EXISTING_LINE=$(grep "^$SLUG|" "$MANIFEST" 2>/dev/null); then
  # Idempotent: Register site / kickoff retry after apps.conf was written earlier.
  existing_dir=$(printf '%s' "$EXISTING_LINE" | cut -d'|' -f4)
  existing_base=$(basename "$existing_dir")
  repo_name="${GH_REPO##*/}"
  if [ "$existing_base" != "$SLUG" ] && [ "$existing_base" != "$repo_name" ]; then
    echo "✗ '$SLUG' already in scripts/hetzner/apps.conf but repo path '$existing_dir' is incompatible with --repo $GH_REPO" >&2
    exit 1
  fi
  ALREADY=1
  REPO_DIR="$existing_dir"
  # The row records the checkout path of the machine that wrote it. A row that
  # reached main in a pull request from a laptop says /home/g/dev/<slug>, a
  # path the box does not have and ubuntu cannot create, so the clone below
  # could only fail there. Same field, same answer as deploy.sh's
  # REPO_OVERRIDE: the checkout is this host's; the row is left as it is.
  if [ ! -e "$REPO_DIR" ] && [ "$(dirname "$REPO_DIR")" != "$DEV_ROOT" ]; then
    REPO_DIR="$DEV_ROOT/$existing_base"
    say "the row's checkout path ($existing_dir) is another machine's — using $REPO_DIR here"
  fi
  PORT=$(printf '%s' "$EXISTING_LINE" | cut -d'|' -f2)
  say "'$SLUG' already in scripts/hetzner/apps.conf — re-ensuring deploy.yml, secret, sync-infra"
else
  if cat $(registers) | grep -v '^#' | cut -d'|' -f3 | tr ',' '\n' | grep -qx "$SLUG.$BASE_DOMAIN"; then
    echo "✗ $SLUG.$BASE_DOMAIN is already served by another entry" >&2; exit 1
  fi
  if grep -q "^$SLUG|" "$RELEASE_MANIFEST" 2>/dev/null; then
    echo "✗ '$SLUG' is registered on main but not in the durable register at $MANIFEST — pull it before registering" >&2; exit 1
  fi
  for reserved in www api app admin support security billing pay wallet login auth account \
                  mail smtp imap ns1 ns2 mx cdn static assets vpn db status staging dev test \
                  preview bridge loki orangecat supabase solon evig revampit root system; do
    [ "$SLUG" = "$reserved" ] && { echo "✗ '$SLUG' is reserved (infrastructure or impersonation risk)" >&2; exit 1; }
  done
  REPO_DIR="$DEV_ROOT/$SLUG"
  PORT=$(cat $(registers) | grep -v '^#' | cut -d'|' -f2 | grep -E '^[0-9]+$' | sort -n | tail -1)
  PORT=$((PORT + 1))
  # The register does not know every service on the box. annushka's enquiry
  # API has listened on 4030 for days without a row, so probe-loop2 was handed
  # 4030, crash-looped on EADDRINUSE and every deploy rolled back
  # (2026-09-26). Skip any port something already listens on.
  # BOX_LISTENING_PORTS (space-separated) replaces the live read in tests.
  if [ -n "${BOX_LISTENING_PORTS+x}" ]; then
    in_use="$(printf '%s\n' $BOX_LISTENING_PORTS)"
  elif [ "$DRY" != 1 ]; then
    in_use="$(box "ss -Htln" 2>/dev/null | awk '{print $4}' | sed 's/.*://' | sort -un)"
  else
    in_use=""
  fi
  while [ -n "$in_use" ] && grep -qx "$PORT" <<<"$in_use"; do
    say "port $PORT is already in use on the box (a service outside the register) — skipping it"
    PORT=$((PORT + 1))
  done
fi
say "port $PORT$([ "$ALREADY" = 1 ] && echo ' (existing)' || echo ' (next free after the highest in either register)')"
say "host $SLUG.$BASE_DOMAIN"
say "repo $GH_REPO  ->  $REPO_DIR"
say "manifest $MANIFEST"

# ----------------------------------------------------------------- checkout
echo "→ checkout"
# canonical_repo <owner/name>: the name GitHub resolves it to today. A repo
# transferred to another owner keeps answering under its old name, and the
# checkout's remote may carry either — comparing the two as strings called a
# legitimate checkout "another repository" after kaffeeklappe-sep11 moved
# from catomean to bitbaum (2026-09-11). Falls back to the input when offline.
canonical_repo() {
  local n
  n=$(env -u GH_TOKEN -u GITHUB_TOKEN gh api "repos/$1" --jq .full_name 2>/dev/null \
      || gh api "repos/$1" --jq .full_name 2>/dev/null || true)
  printf '%s' "${n:-$1}"
}
if [ -e "$REPO_DIR" ]; then
  actual_repo=$(git -C "$REPO_DIR" remote get-url origin | sed -E 's#^https://([^@/]+@)?github.com/##; s#^git@github.com:##; s#\.git$##')
  if [ "$actual_repo" != "$GH_REPO" ] && [ "$(canonical_repo "$actual_repo")" != "$(canonical_repo "$GH_REPO")" ]; then
    echo "ERROR: existing checkout belongs to another repository ($actual_repo, expected $GH_REPO)" >&2; exit 1
  fi
  say "exists $REPO_DIR — leaving contents alone"
else
  run "gh repo clone '$GH_REPO' '$REPO_DIR'"
fi

# ------------------------------------------------------------- runtime env
# Before the shim: pushing deploy.yml to main starts the site's first Deploy
# at once, and that job pulls /opt/<slug>/shared/.env from the box. Written
# after sync-infra, the env did not exist yet and velokiosk-sep10's first
# Deploy failed on "no runtime .env found" (2026-09-10). Never overwrites an
# existing environment.
echo "→ runtime env"
if [ "$DRY" = 1 ]; then
  say "DRY  would ensure /opt/$SLUG/shared/.env (NODE_ENV=production, PORT=$PORT)"
  [ -z "$FIRST_ADMIN" ] || say "DRY  would name the first admin (OWNER_ACTOR_IDS) if this run creates that env"
else
  # "created" is printed only by the branch that writes a brand-new env.
  ENV_STATE=$(box "sudo mkdir -p /opt/$SLUG/shared && sudo chown -R ubuntu:ubuntu /opt/$SLUG
    if [ ! -f /opt/$SLUG/shared/.env ]; then
      if [ -f /opt/$SLUG/app/.env ]; then cp -p /opt/$SLUG/app/.env /opt/$SLUG/shared/.env
      else (umask 077; printf 'NODE_ENV=production\nPORT=$PORT\n' > /opt/$SLUG/shared/.env); echo created; fi
    fi")
  say "/opt/$SLUG/shared/.env present"
  # The first admin is named in the run that creates the env and in no other:
  # a site that already has an env is never given an admin by a re-run.
  # Non-fatal: a site without the line deploys and runs as it did before.
  if [ -z "$FIRST_ADMIN" ]; then
    :
  elif [ "$ENV_STATE" != created ]; then
    say "the env was already there — first admin left as it is"
  elif bash "$HERE/first-admin-on-box.sh" "$SLUG" "$FIRST_ADMIN"; then
    say "first admin named in /opt/$SLUG/shared/.env (OWNER_ACTOR_IDS)"
  else
    say "⚠ could not name the first admin — the site still deploys, without one"
  fi
fi

# ------------------------------------------------------- database + secrets
# A repo seeded from the fleet starter keeps its accounts in Postgres and
# signs sessions with BETTER_AUTH_SECRET. Without them the site serves pages
# while /api/health is red and nobody can sign up, so a starter gets its
# database and secrets here — ON THE BOX, where they are generated and stay
# (provision-db-on-box.sh). Non-fatal like the widget: the register row then
# carries db '-' and the summary says what is missing.
echo "→ database + secrets"
DB_NAME="-"
DB_TODO=""
if [ -d "$REPO_DIR/drizzle" ] && ls "$REPO_DIR"/drizzle/[0-9]*.sql >/dev/null 2>&1; then
  if [ "$DRY" = 1 ]; then
    say "DRY  bash $HERE/provision-db-on-box.sh $SLUG"
  elif DB_NAME=$(bash "$HERE/provision-db-on-box.sh" "$SLUG"); then
    say "database $DB_NAME and the auth/seal secrets are in /opt/$SLUG/shared/.env"
  else
    DB_NAME="-"
    DB_TODO="
  The site has NO database yet, so accounts are off and /api/health is red:
       bash $HERE/provision-db-on-box.sh $SLUG
     then set the db column of its apps.conf row to the name it prints and redeploy."
    say "⚠ could not provision the database — see the summary"
  fi
else
  say "no drizzle/ migrations in the repo — no database needed"
fi

# --------------------------------------------------------------- workflows
# deploy.yml (the CD shim) and the starter's other workflows (from site-template) are
# written to the remote through the GitHub Contents API, never through the
# clone. The clone under DEV_ROOT is the box agent's WORKSPACE: on 2026-09-11
# this step committed auto-merge.yml onto the agent's feature branch there and
# then failed to push it. The remote is the only state that matters here.
# Identity: this host's gh login first (it has the `workflow` scope the
# studio needs), the caller's token second.
echo "→ workflows"
WF_TMP="$(mktemp -d)"
trap 'rm -rf "$WF_TMP"' EXIT
write_deploy_yml() {
  cat > "$WF_TMP/deploy.yml" <<YML
name: Deploy

on:
  workflow_dispatch: {}
  push:
    branches: [main]

# The shared deploy refuses a commit whose CI is red by reading this commit's
# workflow runs. On a PRIVATE repo the org's default token cannot read Actions,
# so the gate saw "API unreachable" and passed every deploy (2026-09-26).
permissions:
  contents: read
  actions: read

jobs:
  deploy:
    uses: ${WORKFLOW_OWNER}/loki/.github/workflows/selfhost-deploy.yml@main
    with:
      app: ${SLUG}
    secrets:
      HETZNER_SSH_PRIVATE_KEY: \${{ secrets.HETZNER_SSH_PRIVATE_KEY }}
YML
}
# The release under /opt carries scripts/site-template without its .github
# directory; the durable checkout follows main and has the files.
SITE_TEMPLATE_WF="$HERE/../site-template/.github/workflows"
[ -d "$FC_REPO/scripts/site-template/.github/workflows" ] && SITE_TEMPLATE_WF="$FC_REPO/scripts/site-template/.github/workflows"
# Which workflows the repo gets from the starter. A repo made from the fleet
# starter (kickoff "nextjs-tailwind", or new-site.sh) gets all of them; their
# ci.yml runs the starter's own `verify` and integration suite, which another
# repo does not have — so anything else gets the golden CI floor (`pnpm run verify`) written below, and an existing
# ci.yml there is never overwritten.
STARTER_WORKFLOWS="ci.yml live-check.yml codeql.yml secret-scan.yml dependency-audit.yml"
is_starter_repo() {
  [ -f "$REPO_DIR/package.json" ] || return 1
  node -e 'const s=require(process.argv[1]).scripts||{}; process.exit(s.verify && s["test:integration"] ? 0 : 1)' \
    "$REPO_DIR/package.json" 2>/dev/null
}
write_floor_ci() {
  cat > "$WF_TMP/ci.yml" <<'YML'
name: CI

# The golden CI floor (bitbaum/fleet templates/ci): `pnpm run verify` is the
# one definition of verified, run verbatim. Seeded by Loki's register-site.sh.
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  workflow_dispatch: {}

concurrency:
  group: ci-${{ github.ref }}-${{ github.ref == 'refs/heads/main' && github.sha || 'branch' }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  verify:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - name: Cache Next.js build
        uses: actions/cache@v6
        with:
          path: .next/cache
          key: nextjs-${{ runner.os }}-${{ hashFiles('pnpm-lock.yaml') }}-${{ github.sha }}
          restore-keys: |
            nextjs-${{ runner.os }}-${{ hashFiles('pnpm-lock.yaml') }}-
            nextjs-${{ runner.os }}-
      - run: pnpm run verify
YML
}
SIDECARS=""
write_sidecar_workflows() {
  local f
  if is_starter_repo; then
    SIDECARS="$STARTER_WORKFLOWS"
  else
    SIDECARS="ci.yml"
    write_floor_ci
  fi
  for f in $SIDECARS; do
    [ -f "$WF_TMP/$f" ] && continue
    [ -f "$SITE_TEMPLATE_WF/$f" ] || { say "⚠ site-template has no $f — skipping"; continue; }
    sed "s|__SLUG__|$SLUG|g; s|__HOST__|$SLUG.$BASE_DOMAIN|g; s|__WORKFLOW_OWNER__|$WORKFLOW_OWNER|g" "$SITE_TEMPLATE_WF/$f" > "$WF_TMP/$f"
  done
}
gh_host() { env -u GH_TOKEN -u GITHUB_TOKEN gh "$@"; }
remote_workflow_sha() {
  gh_host api "repos/$GH_REPO/contents/.github/workflows/$1" --jq .sha 2>/dev/null \
    || gh api "repos/$GH_REPO/contents/.github/workflows/$1" --jq .sha 2>/dev/null
}
remote_workflow_body() {
  gh_host api "repos/$GH_REPO/contents/.github/workflows/$1" --jq .content 2>/dev/null | base64 -d 2>/dev/null
}
workflow_on_remote() { remote_workflow_sha "$1" >/dev/null; }
shim_on_remote() { workflow_on_remote deploy.yml; }
put_workflow() {
  local f="$1" msg="$2" sha ident
  sha=$(remote_workflow_sha "$f" || true)
  for ident in host caller; do
    if [ "$ident" = host ]; then
      gh_host api -X PUT "repos/$GH_REPO/contents/.github/workflows/$f" -f message="$msg" -f branch=main \
        -f content="$(base64 -w0 < "$WF_TMP/$f")" ${sha:+-f sha="$sha"} >/dev/null 2>&1 && { say "$f written ($ident gh login)"; return 0; }
    else
      gh api -X PUT "repos/$GH_REPO/contents/.github/workflows/$f" -f message="$msg" -f branch=main \
        -f content="$(base64 -w0 < "$WF_TMP/$f")" ${sha:+-f sha="$sha"} >/dev/null 2>&1 && { say "$f written ($ident token)"; return 0; }
    fi
  done
  say "⚠ $f could not be written to $GH_REPO by any identity here"
  return 1
}
write_deploy_yml
write_sidecar_workflows
if [ "$DRY" = 1 ]; then
  say "DRY  would write deploy.yml and $SIDECARS (from site-template) to $GH_REPO via the Contents API"
else
  if ! workflow_on_remote deploy.yml; then
    put_workflow deploy.yml "chore: add self-host deploy shim for $SLUG" || true
  elif remote_workflow_body deploy.yml | grep -q 'secrets: inherit'; then
    # Cross-owner callers (e.g. catomean/* → bitbaum/loki) cannot inherit.
    put_workflow deploy.yml "fix: pass HETZNER_SSH_PRIVATE_KEY explicitly for cross-owner deploy" || true
  else
    say "deploy.yml already on the remote"
  fi
  shim_on_remote || { echo "ERROR: deploy.yml is not on $GH_REPO — no identity available here may write workflows" >&2; exit 1; }
  # A sidecar already on the remote is refreshed when the template moved on:
  # the site-template is the one copy of "how a site verifies and ships", and
  # a site registered last week must not keep last week's CI forever.
  for f in $SIDECARS; do
    [ -f "$WF_TMP/$f" ] || continue
    # Non-starter apps already own their CI and auto-merge workflows. Preserve
    # those even if the GitHub API temporarily cannot read the remote path:
    # treating a 403/timeout as "missing" overwrote BiasLens's proven CI on
    # its first registration. The local checkout is positive evidence that
    # the workflow exists. Only the Deploy shim belongs to the registrar.
    if ! is_starter_repo && [ -f "$REPO_DIR/.github/workflows/$f" ]; then
      say "$f is present in the non-starter checkout — preserving product-owned workflow"
      continue
    fi
    if ! workflow_on_remote "$f"; then
      put_workflow "$f" "ci: $f (seeded by Loki register from the fleet starter)" \
        || say "⚠ $f is not on $GH_REPO — agent PRs on this site will wait for a human merge"
    elif [ "$f" = live-check.yml ]; then
      # The pages it asks for are the product's own; the starter's list is only
      # a beginning (klangy's was overwritten at its registration, 2026-12-23).
      say "live-check.yml already on the remote — it names this product's pages, kept"
    elif [ "$f" = ci.yml ] && ! is_starter_repo; then
      say "ci.yml already on the remote — a non-starter repo keeps its own"
    elif ! remote_workflow_body "$f" | cmp -s - "$WF_TMP/$f"; then
      put_workflow "$f" "ci: refresh $f from the Loki site-template" || say "⚠ $f on $GH_REPO is stale and could not be refreshed"
    else
      say "$f already on the remote"
    fi
  done
fi

# ----------------------------------------------------------------- ci secret
echo "→ ci secret"
if [ "$CI_PRESET" = 1 ]; then
  SECRET_OK=1
  say "HETZNER_SSH_PRIVATE_KEY on $GH_REPO is the caller's (--ci-preset) — not written from here"
elif [ "$DRY" = 1 ]; then
  say "DRY  gh secret set HETZNER_SSH_PRIVATE_KEY --repo $GH_REPO < $DEPLOY_KEY_PATH"
elif [ ! -r "$DEPLOY_KEY_PATH" ]; then
  SECRET_OK=0
  say "no key at $DEPLOY_KEY_PATH — CD will not reach the box."
elif SECRET_ERR=$(gh secret set HETZNER_SSH_PRIVATE_KEY --repo "$GH_REPO" < "$DEPLOY_KEY_PATH" 2>&1 >/dev/null); then
  SECRET_OK=1
  say "HETZNER_SSH_PRIVATE_KEY set on $GH_REPO"
else
  SECRET_OK=0
  # gh's own first line and the login it acted as, where this used to say
  # "(gh auth?)": the guess cost a run to learn whether it was the login, its
  # scopes or its access to the repository (tlonix, 2026-12-18). Neither line
  # can carry the key: gh reads it from stdin and reports the API's answer.
  say "could not set the secret — CD will not reach the box until it is set."
  say "  gh said: $(printf '%s' "$SECRET_ERR" | head -1 | cut -c1-200)"
  say "  acting as: $(gh api user --jq .login 2>/dev/null || echo 'a token gh cannot name a user for')"
fi

[ "$DRY" = 1 ] || [ "$SECRET_OK" = 1 ] || { echo "ERROR: deploy secret was not installed" >&2; exit 1; }

# ------------------------------------------------------------- ci variable
# The deploy also needs HETZNER_IP. It exists as an ORG variable, and on the
# org's Free plan GitHub gives org secrets and variables to PUBLIC repos only.
# Loki provisions repos private by default, so a private site got the key
# above but no address: Farmhouse (2026-09-26) failed every Deploy with "org
# variable HETZNER_IP is unset". Setting it on the repo works for both
# visibilities. The value is the box address from _box-env.sh, not a secret.
echo "→ ci variable"
if [ "$CI_PRESET" = 1 ]; then
  say "HETZNER_IP on $GH_REPO is the caller's (--ci-preset) — not written from here"
elif [ "$DRY" = 1 ]; then
  say "DRY  gh variable set HETZNER_IP --repo $GH_REPO --body $HETZNER_IP"
elif gh variable set HETZNER_IP --repo "$GH_REPO" --body "$HETZNER_IP" 2>/dev/null; then
  say "HETZNER_IP set on $GH_REPO"
else
  echo "ERROR: could not set HETZNER_IP on $GH_REPO — a private repo cannot see the org variable, so its Deploy would fail" >&2
  exit 1
fi

# ------------------------------------------------------------------- register
echo "→ register"
if [ "$ALREADY" = 1 ]; then
  say "apps.conf row already present — not appending"
elif [ "$DRY" = 1 ]; then
  LINE="$SLUG|$PORT|$SLUG.$BASE_DOMAIN|$REPO_DIR|.|$DB_NAME|$OWNER|$KIND|$STATUS|$PLAN|$PRICE|$(date -u +%Y-%m-%d)"
  say "DRY  append: $LINE"
else
  LINE="$SLUG|$PORT|$SLUG.$BASE_DOMAIN|$REPO_DIR|.|$DB_NAME|$OWNER|$KIND|$STATUS|$PLAN|$PRICE|$(date -u +%Y-%m-%d)"
  printf '%s\n' "$LINE" >> "$MANIFEST"
  say "appended to $MANIFEST"
  publish_register_row "$SLUG" "$LINE"
fi

# ------------------------------------------------------------------------ box
echo "→ box (systemd unit, launch.sh, Caddy vhost, monitoring)"
run "bash '$SYNC_INFRA' '$SLUG'"

# --------------------------------------------------------------------- deploy
if [ "$DEPLOY" = 1 ]; then
  echo "→ deploy"
  # REPO_OVERRIDE: deploy.sh reads the checkout path from the row, which may be
  # another machine's (above).
  run "REPO_OVERRIDE='$REPO_DIR' bash '$DEPLOY_SH' '$SLUG'"
fi

# ----------------------------------------------------------------------- next
if   [ "$DRY" = 1 ];      then SECRET_OK_LABEL="would be set from $DEPLOY_KEY_PATH"
elif [ "$SECRET_OK" = 1 ]; then SECRET_OK_LABEL="set — push deploys"
else                            SECRET_OK_LABEL="NOT set — CD cannot reach the box"; fi
STATUS_LABEL="registered for CD"
REGISTER_NOTE="$SLUG|$PORT|... in scripts/hetzner/apps.conf"
if [ "$ALREADY" = 1 ]; then
  STATUS_LABEL="already registered for CD"
  REGISTER_NOTE="$REGISTER_NOTE (existing)"
fi
cat <<NEXT

✓ $TITLE $STATUS_LABEL

  live      https://$SLUG.$BASE_DOMAIN
  repo      https://github.com/$GH_REPO
  register  $REGISTER_NOTE

  ci        deploy key ${SECRET_OK_LABEL}

NEXT
if [ "$ALREADY" != 1 ]; then
  cat <<NEXT
  Still yours to do:

  1. Commit the register change in the loki checkout:
       cd $(dirname "$MANIFEST")/../.. && git add scripts/hetzner/apps.conf && git commit

  2. If first deploy failed, fix the app until \`next build\` works, then push main (or workflow_dispatch Deploy).
${DB_TODO}
NEXT
else
  cat <<NEXT
  Still yours to do:

  1. If the hostname 502s, run deploy.sh for this slug (or workflow_dispatch Deploy) once CI is green.
NEXT
fi
