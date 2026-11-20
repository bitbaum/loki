#!/usr/bin/env bash
# Regression test for the nightly pg-backup runner — runs anywhere, no box.
#
# The runner ships as the <<'SH' heredoc inside install-backups.sh. This
# extracts that exact payload (no second copy to drift), points its /opt and
# /etc at a planted tree, stubs sudo/docker/restic on PATH, and asserts what
# the 2026-11-20 incident lacked: a failed off-box push says WHY in the
# journal, a stale lock heals itself, and the config snapshot does not trip
# over a systemd drop-in directory.
#
# Usage: scripts/hetzner/test-pg-backup.sh
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SRC="$HERE/install-backups.sh"
[ -f "$SRC" ] || { echo "missing $SRC"; exit 1; }

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
R="$TMP/root"
mkdir -p "$TMP/bin" "$R/opt/backups" "$R/opt/monitoring" "$R/etc/caddy/apps.d" \
         "$R/etc/systemd/system/host-check.service.d" "$R/opt/demo/shared"

sed -n "/<<'SH'\$/,/^SH\$/p" "$SRC" | sed '1d;$d' \
  | sed -e "s#/opt\\b#$R/opt#g" -e "s#/etc/#$R/etc/#g" > "$TMP/pg-backup.sh"
[ -s "$TMP/pg-backup.sh" ] || { echo "FAIL: could not extract the runner"; exit 1; }
chmod +x "$TMP/pg-backup.sh"

echo "SECRET=1" > "$R/opt/demo/shared/.env"
echo "x" > "$R/opt/monitoring/watch.sh"
echo "[Service]" > "$R/etc/systemd/system/host-check.service"
echo "[Timer]" > "$R/etc/systemd/system/host-check.timer"
echo "[Service]" > "$R/etc/systemd/system/host-check.service.d/override.conf"
echo 'export RESTIC_REPOSITORY="sftp:u1@u1.example:/pg"' > "$R/opt/backups/restic.env"

# ── Stubs ────────────────────────────────────────────────────────────────────
cat > "$TMP/bin/sudo" <<'STUB'
#!/usr/bin/env bash
[ "$1" = "-u" ] && shift 2
case "$1" in psql) echo "appdb";; *) echo "data";; esac
STUB
cat > "$TMP/bin/docker" <<'STUB'
#!/usr/bin/env bash
exit 1
STUB
# restic: behaviour per $RESTIC_MODE; every call is appended to $CALLS.
cat > "$TMP/bin/restic" <<'STUB'
#!/usr/bin/env bash
echo "$1" >> "$CALLS"
case "$RESTIC_MODE:$1" in
  locked:snapshots)
    [ -e "$TMP/unlocked" ] && exit 0
    echo "unable to create lock in backend: repository is already locked exclusively by PID 77 on laptop by george" >&2; exit 1;;
  locked:unlock) touch "$TMP/unlocked"; exit 0;;
  hang:snapshots|hang:init) exit 124;;
  auth:snapshots) echo "Fatal: wrong password or no key found" >&2; exit 12;;
  missing:snapshots) echo "Fatal: repository does not exist: unable to open config file" >&2; exit 10;;
  pushfail:backup) echo "Fatal: unable to save snapshot: sftp: no space left on device" >&2; exit 1;;
  *) exit 0;;
esac
STUB
chmod +x "$TMP/bin/"*
export PATH="$TMP/bin:$PATH" TMP CALLS="$TMP/calls"

fails=0
check(){ if [ "$2" -eq 0 ]; then echo "ok   $1"; else echo "FAIL $1"; fails=$((fails+1)); fi; }
run(){ : > "$CALLS"; rm -f "$TMP/unlocked"; r=0; RESTIC_MODE="$1" "$TMP/pg-backup.sh" > "$TMP/out" 2>&1 || r=$?; echo "$r" > "$TMP/rc"; }
rc(){ cat "$TMP/rc"; }
has(){ grep -qF -- "$1" "$TMP/out"; }
called(){ grep -qx "$1" "$CALLS"; }

# 1. Healthy repo: push ok, exit 0, no init/unlock.
run ok
check "healthy: exits 0 (got $(rc))" "$([ "$(rc)" -eq 0 ] && echo 0 || echo 1)"
check "healthy: push ok logged" "$(has 'restic push ok' && echo 0 || echo 1)"
check "healthy: neither init nor unlock run" "$(! called init && ! called unlock && echo 0 || echo 1)"

# 2. The config snapshot skips the drop-in DIR but keeps its .conf.
check "cfg: no 'omitting directory' from install" "$(! has 'omitting directory' && echo 0 || echo 1)"
check "cfg: host-check drop-in conf staged" \
  "$([ -f "$R/opt/backups/config/systemd/host-check.service.d__override.conf" ] && echo 0 || echo 1)"
check "cfg: host-check unit + timer still staged" \
  "$([ -f "$R/opt/backups/config/systemd/host-check.service" ] && [ -f "$R/opt/backups/config/systemd/host-check.timer" ] && echo 0 || echo 1)"

# 3. A stale lock is removed and the push goes through.
run locked
check "stale lock: unlock run, then exit 0 (got $(rc))" "$(called unlock && [ "$(rc)" -eq 0 ] && echo 0 || echo 1)"
check "stale lock: the lock holder is named in the log" "$(has 'locked exclusively by PID 77 on laptop' && echo 0 || echo 1)"
check "stale lock: push ok after retry" "$(has 'restic push ok' && echo 0 || echo 1)"

# 4. A dead link says so, fails, and does not burn a second timeout on init.
run hang
check "no answer: exits 1 (got $(rc))" "$([ "$(rc)" -eq 1 ] && echo 0 || echo 1)"
check "no answer: log says 'no answer in 120s'" "$(has 'unreachable — local dump kept, off-box skipped: no answer in 120s' && echo 0 || echo 1)"
check "no answer: init not attempted" "$(! called init && echo 0 || echo 1)"

# 5. Wrong password: restic's message reaches the journal; no init.
run auth
check "auth: exits 1 with restic's reason" "$([ "$(rc)" -eq 1 ] && has 'wrong password or no key found' && has '(exit 12)' && echo 0 || echo 1)"
check "auth: init not attempted" "$(! called init && echo 0 || echo 1)"

# 6. Fresh Storage Box: init runs, push goes through.
run missing
check "fresh repo: init then push ok (got $(rc))" "$(called init && has 'restic push ok' && [ "$(rc)" -eq 0 ] && echo 0 || echo 1)"

# 7. A failed push names the reason.
run pushfail
check "push failed: exits 1 with restic's reason" "$([ "$(rc)" -eq 1 ] && has 'push failed — local dump kept: Fatal: unable to save snapshot' && echo 0 || echo 1)"

[ "$fails" -eq 0 ] && echo "all pg-backup checks passed" || { echo "$fails pg-backup check(s) failed"; sed 's/^/  | /' "$TMP/out"; exit 1; }
