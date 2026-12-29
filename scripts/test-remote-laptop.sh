#!/usr/bin/env bash
# Laptop walk for remote view and control. Throwaway home, localhost server,
# its own database. Never a production token. Rollback is the last step.
#
# AccountKit can run on this walk: the server starts with AUTH_RUNTIME=accountkit
# against loki_remote_test. The AccountKit stamp, re-auth, and sign-out paths
# are also covered by scripts/test/fresh-auth-hooks.ts and
# scripts/test/fresh-auth-reauth.ts.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REAL_HOME="${HOME}"
COMMIT="$(git -C "$ROOT" rev-parse HEAD)"
WORK="$(mktemp -d /tmp/loki-remote-src.XXXXXX)"
TEST_HOME="$(mktemp -d /tmp/loki-remote-home.XXXXXX)"
DB_NAME="loki_remote_test"
SERVER_PID=""
DESKTOP_PID=""
CREATED_DB=0
FC_BEFORE="$(mktemp)"
find /tmp -maxdepth 1 -name 'fc-cmd-*' -print 2>/dev/null | sort > "$FC_BEFORE" || true

stop_group() {
  local pid="$1"
  [[ -n "$pid" ]] || return 0
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  sleep 0.2
  kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
}

rollback() {
  stop_group "$DESKTOP_PID"
  stop_group "$SERVER_PID"
  export HOME="$REAL_HOME"
  case "$TEST_HOME" in
    /tmp/loki-remote-home.*) rm -rf "$TEST_HOME" ;;
  esac
  if [[ -f "$FC_BEFORE" ]]; then
    find /tmp -maxdepth 1 -name 'fc-cmd-*' -print 2>/dev/null | sort | comm -13 "$FC_BEFORE" - | while read -r f; do
      rm -f "$f"
    done
    rm -f "$FC_BEFORE"
  fi
  if [[ "$CREATED_DB" == 1 ]] && command -v dropdb >/dev/null 2>&1; then
    dropdb --if-exists "$DB_NAME" >/dev/null 2>&1 || true
  fi
  if [[ "$WORK" == /tmp/loki-remote-src.* ]]; then
    git -C "$ROOT" worktree remove --force "$WORK" >/dev/null 2>&1 || rm -rf "$WORK"
  fi
}
trap rollback EXIT

if [[ "${LOKI_REMOTE_LAPTOP:-}" != "1" ]]; then
  echo "Set LOKI_REMOTE_LAPTOP=1 to run the laptop walk."
  exit 1
fi

if pgrep -u "$(id -u)" -x loki-desktop >/dev/null || pgrep -u "$(id -u)" -x loki-desktop-bin >/dev/null; then
  echo "Quit Loki Desktop first. This walk does not stop it."
  exit 1
fi

git -C "$ROOT" worktree add --detach "$WORK" "$COMMIT" >/dev/null

export HOME="$TEST_HOME"
export LOKI_WEB_URL="http://127.0.0.1:3010"
case "$HOME" in
  /tmp/loki-remote-home.*) ;;
  *) echo "HOME is not the throwaway directory."; exit 1 ;;
esac
case "$LOKI_WEB_URL" in
  http://127.0.0.1|http://localhost|http://127.0.0.1:*|http://localhost:*) ;;
  *) echo "LOKI_WEB_URL must be localhost."; exit 1 ;;
esac

# Only the database this script creates. Any other name is refused before the schema push.
DB_URL="${TEST_DATABASE_URL:-postgresql://127.0.0.1:5432/${DB_NAME}}"
db_parts="$(python3 - "$DB_URL" <<'PY'
import sys
from urllib.parse import urlparse
parsed = urlparse(sys.argv[1])
print((parsed.hostname or "") + " " + (parsed.path or "").lstrip("/"))
PY
)"
db_host="${db_parts%% *}"
db_path="${db_parts#* }"
case "$db_host" in
  127.0.0.1|localhost|::1) ;;
  *) echo "TEST_DATABASE_URL must be localhost."; exit 1 ;;
esac
if [[ "$db_path" != "$DB_NAME" ]]; then
  echo "TEST_DATABASE_URL must name loki_remote_test."
  exit 1
fi

if command -v psql >/dev/null 2>&1 && psql -d postgres -Atqc "select 1 from pg_database where datname='${DB_NAME}'" | grep -qx 1; then
  echo "loki_remote_test already exists. Drop it or use a machine where this walk can create it."
  exit 1
fi
createdb "$DB_NAME"
CREATED_DB=1
if ! command -v psql >/dev/null 2>&1; then
  echo "This walk needs psql, so it can create the pgvector extension."
  exit 1
fi
if ! psql -d "$DB_NAME" -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null; then
  echo "This walk needs the pgvector extension. Install the Postgres pgvector package, then run: CREATE EXTENSION vector;"
  exit 1
fi

WALK_EMAIL="laptop-walk@example.test"
WALK_PASSWORD="laptop-walk-$(openssl rand -hex 8)"
DESKTOP_BIN=""

SESSION_TYPE="x11"
if [[ -n "${WAYLAND_DISPLAY:-}" ]]; then
  SESSION_TYPE="wayland"
elif [[ -z "${DISPLAY:-}" ]]; then
  echo "No Wayland display and no X11 display."
  exit 1
fi

cd "$WORK"
setsid env -i \
  HOME="$TEST_HOME" \
  PATH="$PATH" \
  DISPLAY="${DISPLAY:-}" \
  WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-}" \
  XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-}" \
  XDG_SESSION_TYPE="$SESSION_TYPE" \
  XAUTHORITY="${XAUTHORITY:-}" \
  LOKI_WEB_URL="$LOKI_WEB_URL" \
  DATABASE_URL="$DB_URL" \
  DATABASE_POOL_URL="$DB_URL" \
  AUTH_SECRET="$(openssl rand -hex 32)" \
  AUTH_TRUST_HOST=true \
  AUTH_URL="$LOKI_WEB_URL" \
  AUTH_RUNTIME=accountkit \
  LOKI_SIGNUPS_OPEN=true \
  WALK_EMAIL="$WALK_EMAIL" \
  WALK_PASSWORD="$WALK_PASSWORD" \
  bash -c '
    set -euo pipefail
    pnpm install --frozen-lockfile
    # desktop/ has its own lockfile and is outside the pnpm workspace.
    if [[ -f desktop/package-lock.json ]]; then
      npm ci --prefix desktop
    else
      pnpm --dir desktop install
    fi
    pnpm exec drizzle-kit push --force
    npx tsx scripts/dev/seed-remote-laptop-user.ts "$WALK_EMAIL" "$WALK_PASSWORD"
    pnpm run build
    if command -v nix >/dev/null 2>&1; then
      nix build .#desktop --out-link desktop-nix
      test -x desktop-nix/bin/loki-desktop
    else
      python3 -c "import gi; gi.require_version(\"Gio\", \"2.0\")" || {
        echo "Wayland control needs PyGObject. Install python3-gi, or build with Nix."
        exit 1
      }
      command -v xdotool >/dev/null || {
        echo "X11 control needs xdotool. Install xdotool, or build with Nix."
        exit 1
      }
      pnpm --dir desktop run dist:linux
      test -x desktop/dist/linux-unpacked/loki-desktop
    fi
    pnpm exec next start -H 127.0.0.1 -p 3010
  ' &
SERVER_PID=$!

# A production build and the desktop package take longer than a few minutes.
ready=0
for _ in $(seq 1 1200); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "The test server stopped before it was ready."
    exit 1
  fi
  if [[ -x "$WORK/desktop-nix/bin/loki-desktop" || -x "$WORK/desktop/dist/linux-unpacked/loki-desktop" ]] && curl -sf "http://127.0.0.1:3010/api/health" >/dev/null; then
    ready=1
    break
  fi
  sleep 1
done
if [[ "$ready" != 1 ]]; then
  echo "The build did not finish in time."
  exit 1
fi

if [[ -x "$WORK/desktop-nix/bin/loki-desktop" ]]; then
  DESKTOP_BIN="$WORK/desktop-nix/bin/loki-desktop"
else
  DESKTOP_BIN="$WORK/desktop/dist/linux-unpacked/loki-desktop"
fi

setsid env -i \
  HOME="$TEST_HOME" \
  PATH="$PATH" \
  DISPLAY="${DISPLAY:-}" \
  WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-}" \
  XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-}" \
  XDG_SESSION_TYPE="$SESSION_TYPE" \
  XAUTHORITY="${XAUTHORITY:-}" \
  LOKI_WEB_URL="$LOKI_WEB_URL" \
  "$DESKTOP_BIN" &
DESKTOP_PID=$!

echo "Laptop walk is up on http://127.0.0.1:3010 with HOME=$TEST_HOME."
echo "AccountKit is on for this walk. Sign in as $WALK_EMAIL with password $WALK_PASSWORD."
echo "Approve the pairing code, then check view, control, Stop, away settings, and revoke."
echo "Press Enter to roll back."
read -r _
