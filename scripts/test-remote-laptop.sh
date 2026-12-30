#!/usr/bin/env bash
# Laptop walk for remote view and control. Throwaway home, localhost server,
# its own Postgres. Never a production token. Rollback is the last step.
#
# AccountKit can run on this walk: the server starts with AUTH_RUNTIME=accountkit
# against loki_remote_test. The AccountKit stamp, re-auth, and sign-out paths
# are also covered by scripts/test/fresh-auth-hooks.ts and
# scripts/test/fresh-auth-reauth.ts.
#
# /api/health answers 503 on this local production start when mail or the
# public URL is unset (src/lib/env.ts). The walk treats that Loki body as
# ready: the server answered.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REAL_HOME="${HOME}"

NIX_SHELL_CMD="nix shell --impure --expr 'with import <nixpkgs> {}; let pg = postgresql_17.withPackages (p: [ p.pgvector ]); in [ pg pg.pg_config nodejs_22 pnpm python3 openssl gcc gnumake ]'"

on_nixos() {
  [[ -f /etc/os-release ]] || return 1
  grep -Eq '^(ID|ID_LIKE)=.*(nixos|tlonix)' /etc/os-release
}

# Debian and Ubuntu keep initdb off the default PATH.
if ! command -v initdb >/dev/null 2>&1; then
  for bindir in /usr/lib/postgresql/*/bin; do
    if [[ -x "$bindir/initdb" ]]; then
      PATH="$bindir:$PATH"
      break
    fi
  done
fi

missing_tools() {
  local missing=()
  command -v node >/dev/null 2>&1 || missing+=("Node")
  command -v pnpm >/dev/null 2>&1 || missing+=("pnpm")
  command -v python3 >/dev/null 2>&1 || missing+=("python3")
  command -v gcc >/dev/null 2>&1 || missing+=("gcc")
  command -v make >/dev/null 2>&1 || missing+=("make")
  command -v openssl >/dev/null 2>&1 || missing+=("openssl")
  command -v psql >/dev/null 2>&1 || missing+=("psql (Postgres)")
  command -v pg_config >/dev/null 2>&1 || missing+=("pg_config")
  command -v initdb >/dev/null 2>&1 || missing+=("initdb (Postgres)")
  command -v pg_ctl >/dev/null 2>&1 || missing+=("pg_ctl (Postgres)")
  if command -v pg_config >/dev/null 2>&1; then
    local shared
    shared="$(pg_config --sharedir 2>/dev/null || true)"
    if [[ -z "$shared" || ! -f "$shared/extension/vector.control" ]]; then
      missing+=("pgvector (Postgres extension vector)")
    fi
  else
    missing+=("pgvector (Postgres extension vector)")
  fi
  if ((${#missing[@]})); then
    printf '%s\n' "${missing[@]}"
    return 1
  fi
  return 0
}

if [[ "${LOKI_REMOTE_LAPTOP:-}" != "1" ]]; then
  echo "Set LOKI_REMOTE_LAPTOP=1 to run the laptop walk."
  exit 1
fi

if ! missing_report="$(missing_tools)"; then
  echo "This walk cannot start. Missing:"
  echo "$missing_report" | sed 's/^/  - /'
  if on_nixos && command -v nix >/dev/null 2>&1 && [[ "${LOKI_REMOTE_NIX_SHELL:-}" != "1" ]]; then
    echo "On NixOS or Tlonix, run it inside:"
    echo "  $NIX_SHELL_CMD --command bash scripts/test-remote-laptop.sh"
    if [[ -t 0 ]]; then
      printf 'Start that shell now? [y/N] '
      read -r answer
      if [[ "$answer" == "y" || "$answer" == "Y" ]]; then
        exec env LOKI_REMOTE_LAPTOP=1 LOKI_REMOTE_NIX_SHELL=1 \
          nix shell --impure --expr 'with import <nixpkgs> {}; let pg = postgresql_17.withPackages (p: [ p.pgvector ]); in [ pg pg.pg_config nodejs_22 pnpm python3 openssl gcc gnumake ]' \
          --command bash "$ROOT/scripts/test-remote-laptop.sh"
      fi
    fi
  fi
  exit 1
fi

COMMIT="$(git -C "$ROOT" rev-parse HEAD)"
WORK="$(mktemp -d /tmp/loki-remote-src.XXXXXX)"
TEST_HOME="$(mktemp -d /tmp/loki-remote-home.XXXXXX)"
DB_NAME="loki_remote_test"
SERVER_PID=""
DESKTOP_PID=""
PG_STARTED=0
PG_PORT=""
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
  if [[ "$PG_STARTED" == 1 && -d "$TEST_HOME/pgdata" ]]; then
    pg_ctl -D "$TEST_HOME/pgdata" -m fast stop >/dev/null 2>&1 || true
  fi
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
  if [[ "$WORK" == /tmp/loki-remote-src.* ]]; then
    git -C "$ROOT" worktree remove --force "$WORK" >/dev/null 2>&1 || rm -rf "$WORK"
  fi
}
trap rollback EXIT

if pgrep -u "$(id -u)" -f 'loki-desktop' >/dev/null; then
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

# Throwaway Postgres under the throwaway home, on a port that is not 5432.
# The system Postgres is left alone.
PGDATA="$TEST_HOME/pgdata"
PG_PORT="$(python3 - <<'PY'
import socket
s = socket.socket()
s.bind(("127.0.0.1", 0))
port = s.getsockname()[1]
s.close()
print(port if port != 5432 else 5433)
PY
)"
if [[ "$PG_PORT" == "5432" ]]; then
  echo "The throwaway Postgres must not use port 5432."
  exit 1
fi
initdb -D "$PGDATA" --auth-local=trust --auth-host=trust >/dev/null
pg_ctl -D "$PGDATA" -l "$TEST_HOME/pg.log" -o "-p $PG_PORT -k $TEST_HOME -h 127.0.0.1" -w start >/dev/null
PG_STARTED=1

DB_URL="postgresql://$(id -un)@127.0.0.1:${PG_PORT}/${DB_NAME}"
PNPM_STORE="${REAL_HOME}/.local/state/loki-remote-pnpm-store"
mkdir -p "$PNPM_STORE"
createdb -h 127.0.0.1 -p "$PG_PORT" "$DB_NAME"
if ! psql -h 127.0.0.1 -p "$PG_PORT" -d "$DB_NAME" -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null; then
  echo "This walk needs the pgvector extension in its own Postgres."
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
  DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}" \
  XDG_CURRENT_DESKTOP="${XDG_CURRENT_DESKTOP:-}" \
  XDG_SESSION_DESKTOP="${XDG_SESSION_DESKTOP:-}" \
  XDG_DATA_DIRS="${XDG_DATA_DIRS:-}" \
  USER="$(id -un)" \
  LANG="${LANG:-C.UTF-8}" \
  SSL_CERT_FILE="${SSL_CERT_FILE:-}" \
  PNPM_STORE="$PNPM_STORE" \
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
    pnpm config set store-dir "$PNPM_STORE" --global
    pnpm install --frozen-lockfile --store-dir "$PNPM_STORE" --prefer-offline --network-concurrency 4
    pnpm exec drizzle-kit push --force
    npx tsx scripts/dev/seed-remote-laptop-user.ts "$WALK_EMAIL" "$WALK_PASSWORD"
    CI=1 pnpm run build
    test -f .next/standalone/server.js
    mkdir -p .next/standalone/.next
    rm -rf .next/standalone/.next/static .next/standalone/public
    cp -r .next/static .next/standalone/.next/static
    cp -r public .next/standalone/public
    if command -v nix >/dev/null 2>&1; then
      nix build .#desktop --out-link desktop-nix
      test -x desktop-nix/bin/loki-desktop
    else
      # desktop/ has its own lockfile and is outside the pnpm workspace.
      if [[ -f desktop/package-lock.json ]]; then
        npm ci --prefix desktop
      else
        pnpm --dir desktop install
      fi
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
    HOSTNAME=127.0.0.1 PORT=3010 node .next/standalone/server.js
  ' </dev/null &
SERVER_PID=$!

server_ready() {
  local body code
  body="$(mktemp)"
  code="$(curl -sS -o "$body" -w '%{http_code}' "http://127.0.0.1:3010/api/health" || true)"
  if grep -q '"app":"loki"' "$body" && { [[ "$code" == "200" ]] || [[ "$code" == "503" ]]; }; then
    rm -f "$body"
    return 0
  fi
  rm -f "$body"
  return 1
}

# A production build and the desktop package take longer than a few minutes.
ready=0
for _ in $(seq 1 1200); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "The test server stopped before it was ready."
    exit 1
  fi
  if [[ -x "$WORK/desktop-nix/bin/loki-desktop" || -x "$WORK/desktop/dist/linux-unpacked/loki-desktop" ]] && server_ready; then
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
  DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}" \
  XDG_CURRENT_DESKTOP="${XDG_CURRENT_DESKTOP:-}" \
  XDG_SESSION_DESKTOP="${XDG_SESSION_DESKTOP:-}" \
  XDG_DATA_DIRS="${XDG_DATA_DIRS:-}" \
  USER="$(id -un)" \
  LANG="${LANG:-C.UTF-8}" \
  SSL_CERT_FILE="${SSL_CERT_FILE:-}" \
  LOKI_WEB_URL="$LOKI_WEB_URL" \
  LOKI_WALK_DEVTOOLS="${LOKI_WALK_DEVTOOLS:-}" \
  "$DESKTOP_BIN" \
  ${LOKI_WALK_DEVTOOLS:+--remote-debugging-address=127.0.0.1 --remote-debugging-port=9229} &
DESKTOP_PID=$!

echo "Laptop walk is up on http://127.0.0.1:3010 with HOME=$TEST_HOME."
echo "AccountKit is on for this walk. Sign in as $WALK_EMAIL with password $WALK_PASSWORD."
echo "Approve the pairing code, then on Compute choose View for this computer. Check the consent card, the picture, Control, Stop, away settings, and revoke."
echo "Press Enter to roll back."
read -r _
