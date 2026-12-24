# shellcheck shell=bash
# One install at a time, whichever machine runs it. Source it, then:
#   hold_box_lock <ssh host> <name>
#
# GitHub and the forge both ship Loki. Their own locks are files on their own
# machines, so on 24 Dec 2026 two installs of one release copied into
# /opt/loki/app at the same moment: files vanished under each other and the
# release did not go live. This lock is a file on the server.
#
# It is held by one ssh connection for as long as this script lives. When the
# script ends, or its machine dies, the connection closes and the lock is free;
# LOKI_BOX_LOCK_MAX is the last resort for a connection nobody closed.
hold_box_lock() {
  local host="$1" name="$2" wait="${LOKI_BOX_LOCK_WAIT:-900}" max="${LOKI_BOX_LOCK_MAX:-2400}" got=""
  local dir="${LOKI_BOX_LOCK_DIR:-/var/lock}"
  coproc BOX_LOCK {
    exec ssh -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ServerAliveCountMax=6 "$host" \
      "flock -w $wait $dir/$name-deploy.lock bash -c 'echo locked; exec timeout $max cat >/dev/null'"
  }
  IFS= read -r -t "$((wait + 30))" -u "${BOX_LOCK[0]}" got || true
  [ "$got" = locked ] && return 0
  echo "✗ another install of $name holds the server, or it cannot be reached: waited ${wait}s" >&2
  return 1
}
