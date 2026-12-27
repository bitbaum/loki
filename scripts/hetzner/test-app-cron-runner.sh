#!/usr/bin/env bash
# Tests for the shared app-cron runner (install-app-crons.sh → /opt/_appcron/run.sh).
#
# On 2026-11-06 appcron-botsmann-rebuild exited 1 with no HTTP line. The runner
# reads CRON_SECRET with `set -e`, and grep exits 1 when the key is absent.
# botsmann's /api/rebuild does not use a secret, so the daily job died before
# curl. A present secret must still be sent, and an HTTP error must still fail
# the unit.
#
# Usage: scripts/hetzner/test-app-cron-runner.sh
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SRC="$HERE/install-app-crons.sh"
[ -f "$SRC" ] || { echo "missing $SRC"; exit 1; }

TMP=$(mktemp -d)
SRV=""
trap 'rm -rf "$TMP"; [ -n "${SRV:-}" ] && kill "$SRV" 2>/dev/null || true' EXIT

sed -n "/<<'SH'\$/,/^SH\$/p" "$SRC" | sed '1d;$d' > "$TMP/run.sh"
[ -s "$TMP/run.sh" ] || { echo "FAIL: could not extract run.sh"; exit 1; }
# Point the env lookup at a fixture. The shipped path stays /opt/<app>/app/.env.
sed -i "s#envf=\"/opt/\${app}/app/.env\"#envf=\"$TMP/app.env\"#" "$TMP/run.sh"
# Same logic, short waits.
sed -i 's#RETRY_SLEEP_SECS=4#RETRY_SLEEP_SECS=0.2#; s#RESTART_WAIT_SECS=60#RESTART_WAIT_SECS=3#; s#RESTART_POLL_SECS=2#RESTART_POLL_SECS=0.2#' "$TMP/run.sh"
chmod +x "$TMP/run.sh"
# The app's start time, as systemd would report it.
BIN="$TMP/bin"; mkdir -p "$BIN"
echo 100 > "$TMP/app-started"
printf '#!/usr/bin/env bash\ncat "%s"\n' "$TMP/app-started" > "$BIN/systemctl"
chmod +x "$BIN/systemctl"
export PATH="$BIN:$PATH"

free_port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()'; }
PORT=$(free_port)
LOG="$TMP/hits.jsonl"

python3 - "$PORT" "$LOG" <<'PY' &
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
port, log = int(sys.argv[1]), sys.argv[2]
class H(BaseHTTPRequestHandler):
    def do_GET(self): self._handle()
    def do_POST(self): self._handle()
    def _handle(self):
        rec = {"path": self.path, "authorization": self.headers.get("Authorization")}
        with open(log, "a") as f:
            f.write(json.dumps(rec) + "\n")
        code = 500 if self.path.endswith("/fail") else 200
        body = b'{"ok":false}' if code == 500 else b'{"revalidated":true}'
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", port), H).serve_forever()
PY
SRV=$!
for _ in $(seq 1 40); do
  curl -s -o /dev/null "http://127.0.0.1:$PORT/api/rebuild" && break
  sleep 0.25
done

pass=0; fail=0
check() {
  if [ "$2" -eq 0 ]; then pass=$((pass+1)); echo "  ✓ $1"
  else fail=$((fail+1)); echo "  ✗ $1"; fi
}

last_hit() { tail -n 1 "$LOG" 2>/dev/null || true; }

run() { # stdout+stderr in $OUT, rc in $RC. set -e must not swallow the job's rc.
  set +e
  OUT=$("$TMP/run.sh" "$@" 2>&1)
  RC=$?
  set -e
}

: > "$LOG"
printf 'DATABASE_URL=postgres://local/botsmann\n' > "$TMP/app.env"
run botsmann "$PORT" /api/rebuild GET
check "absent CRON_SECRET: the job reaches the app and exits 0 (got rc=$RC)" \
  "$([ "$RC" -eq 0 ] && grep -q 'HTTP 200' <<<"$OUT" && echo 0 || echo 1)"
check "absent CRON_SECRET: no Authorization header" \
  "$(python3 -c 'import json,sys; print(0 if json.loads(sys.argv[1]).get("authorization") in (None,"") else 1)' "$(last_hit)")"

rm -f "$TMP/app.env"
: > "$LOG"
run botsmann "$PORT" /api/rebuild GET
check "missing env file: still calls the app and exits 0 (got rc=$RC)" \
  "$([ "$RC" -eq 0 ] && grep -q 'HTTP 200' <<<"$OUT" && echo 0 || echo 1)"

printf 'CRON_SECRET="s3cret"\nOTHER=1\n' > "$TMP/app.env"
: > "$LOG"
run heidi "$PORT" /api/cron/channels POST
check "present quoted CRON_SECRET: exits 0" "$([ "$RC" -eq 0 ] && echo 0 || echo 1)"
check "present quoted CRON_SECRET: sent as Bearer, quotes stripped" \
  "$(python3 -c 'import json,sys; print(0 if json.loads(sys.argv[1]).get("authorization")=="Bearer s3cret" else 1)' "$(last_hit)")"

: > "$LOG"
run botsmann "$PORT" /api/fail GET
check "HTTP 500: still exits non-zero so systemd marks the unit failed (got rc=$RC)" \
  "$([ "$RC" -ne 0 ] && echo 0 || echo 1)"
check "HTTP 500: the status line still reaches the journal" \
  "$(grep -q 'HTTP 500' <<<"$OUT" && echo 0 || echo 1)"

if [ "$(id -u)" -ne 0 ]; then
  printf 'DATABASE_URL=x\n' > "$TMP/app.env"
  chmod 000 "$TMP/app.env"
  run botsmann "$PORT" /api/rebuild GET
  chmod 644 "$TMP/app.env" || true
  check "unreadable env: exits 2, does not pretend the secret is absent (got rc=$RC)" \
    "$([ "$RC" -eq 2 ] && echo 0 || echo 1)"
fi

# A deploy restarts the app under a running job (substrata science, 2026-12-27).
# The stub cuts the first CUTS requests with no reply (curl 52); with "late" the
# new process starts a second after each cut, which is the order on the box.
cut_case() { # cuts restart(late|none) app path -> OUT, RC, HITS
  local port; port=$(free_port)
  echo 100 > "$TMP/app-started"; : > "$TMP/cut-hits"
  python3 - "$port" "$1" "$2" "$TMP" <<'PY' &
import sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
port, cuts, restart, tmp = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3], sys.argv[4]
hits = 0
def write(v):
    with open(f"{tmp}/app-started", "w") as f: f.write(str(v))
class H(BaseHTTPRequestHandler):
    def do_POST(self):
        global hits
        hits += 1
        with open(f"{tmp}/cut-hits", "a") as f: f.write("x")
        if hits <= cuts:
            if restart == "late":
                write(0)
                threading.Timer(1.0, write, [100 + hits]).start()
            self.close_connection = True
            return
        self.send_response(200); self.end_headers()
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", port), H).serve_forever()
import sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
port, cuts, restart, tmp = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3], sys.argv[4]
hits = 0
def write(v):
    with open(f"{tmp}/app-started", "w") as f: f.write(str(v))
class H(BaseHTTPRequestHandler):
    def do_POST(self):
        global hits
        hits += 1
        with open(f"{tmp}/cut-hits", "a") as f: f.write("x")
        if hits <= cuts:
            if restart == "late":
                write(0)
                threading.Timer(1.0, write, [100 + hits]).start()
            self.close_connection = True
            return
        self.send_response(200); self.end_headers()
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", port), H).serve_forever()
PY
  local srv=$!
  python3 - "$port" <<'PY'
import socket, sys, time
for _ in range(80):
    try: socket.create_connection(("127.0.0.1", int(sys.argv[1])), 1).close(); break
    except OSError: time.sleep(0.1)
PY
  run "$3" "$port" "$4" POST
  kill "$srv" 2>/dev/null || true; wait "$srv" 2>/dev/null || true
  HITS=$(wc -c < "$TMP/cut-hits")
}
ok() { if "$@"; then echo 0; else echo 1; fi; }

cut_case 1 late substrata /api/cron/science
check "restart mid-run: a listed job runs again and succeeds (rc=$RC, calls=$HITS)" \
  "$(ok [ "$RC/$HITS" = 0/2 ])"
cut_case 1 none substrata /api/cron/science
check "empty reply without a restart: fails, not repeated (rc=$RC, calls=$HITS)" \
  "$(ok [ "$RC/$HITS" = 52/1 ])"
cut_case 1 late petvity /api/cron/emails
check "restart mid-run: a job that sends mail is not repeated (rc=$RC, calls=$HITS)" \
  "$(ok [ "$RC/$HITS" = 52/1 ])"
cut_case 99 late substrata /api/cron/science
check "an app that restarts under every run still fails, after 4 calls (rc=$RC, calls=$HITS)" \
  "$(ok [ "$RC/$HITS" = 52/4 ])"

LATE_PORT=$(free_port)
(sleep 0.4; exec python3 -m http.server "$LATE_PORT" --bind 127.0.0.1 --directory "$BIN" >/dev/null 2>&1) &
LATE_SRV=$!
run petvity "$LATE_PORT" / GET
kill "$LATE_SRV" 2>/dev/null || true
check "nothing listening yet: any job waits for the app and succeeds (rc=$RC)" "$(ok [ "$RC" -eq 0 ])"
run petvity "$(free_port)" /api/cron/emails POST
check "app stays down: still fails (rc=$RC)" "$(ok [ "$RC" -eq 7 ])"

echo
echo "  ${pass} passed, ${fail} failed"
[ "$fail" -eq 0 ]
