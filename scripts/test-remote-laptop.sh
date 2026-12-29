#!/usr/bin/env bash
# Laptop walk for remote view and control. Throwaway home, localhost server,
# its own database. Never a production token. Rollback is the last step.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REAL_HOME="${HOME}"
COMMIT="$(git -C "$ROOT" rev-parse HEAD)"
WORK="$(mktemp -d /tmp/loki-remote-src.XXXXXX)"
TEST_HOME="$(mktemp -d /tmp/loki-remote-home.XXXXXX)"
DB_NAME="loki_remote_test"
SERVER_PID=""
DESKTOP_PID=""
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
  if command -v dropdb >/dev/null 2>&1; then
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

# Quit a running desktop of this user before the throwaway home starts.
pkill -u "$(id -u)" -x loki-desktop 2>/dev/null || true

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

# The database must be on this machine. A remote URL is refused before any schema push.
DB_URL="${TEST_DATABASE_URL:-postgresql://127.0.0.1:5432/${DB_NAME}}"
db_host="$(python3 - "$DB_URL" <<'PY'
import sys
from urllib.parse import urlparse
host = urlparse(sys.argv[1]).hostname or ""
print(host)
PY
)"
case "$db_host" in
  127.0.0.1|localhost|::1) ;;
  *) echo "TEST_DATABASE_URL must be localhost."; exit 1 ;;
esac

createdb "$DB_NAME" 2>/dev/null || true

# Wayland when the session has it; otherwise the X11 display.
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
  bash -c '
    set -euo pipefail
    pnpm install --frozen-lockfile
    pnpm exec drizzle-kit push --force
    pnpm run build
    pnpm --dir desktop run dist:linux
    test -x desktop/dist/linux-unpacked/loki-desktop
    pnpm exec next start -H 127.0.0.1 -p 3010
  ' &
SERVER_PID=$!

for _ in $(seq 1 180); do
  if curl -sf "http://127.0.0.1:3010/api/health" >/dev/null; then break; fi
  sleep 1
done
test -x "$WORK/desktop/dist/linux-unpacked/loki-desktop"

setsid env -i \
  HOME="$TEST_HOME" \
  PATH="$PATH" \
  DISPLAY="${DISPLAY:-}" \
  WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-}" \
  XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-}" \
  XDG_SESSION_TYPE="$SESSION_TYPE" \
  XAUTHORITY="${XAUTHORITY:-}" \
  LOKI_WEB_URL="$LOKI_WEB_URL" \
  "$WORK/desktop/dist/linux-unpacked/loki-desktop" &
DESKTOP_PID=$!

echo "Laptop walk is up on http://127.0.0.1:3010 with HOME=$TEST_HOME."
echo "Approve the pairing code, then check view, control, Stop, away settings, and revoke."
echo "Press Enter to roll back."
read -r _

# Rollback runs on exit: the desktop and server process groups stop, the
# throwaway home goes, loki_remote_test is dropped, the real home stays.
