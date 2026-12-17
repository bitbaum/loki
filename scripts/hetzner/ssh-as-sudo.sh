#!/usr/bin/env bash
# ssh-as-sudo.sh — reach "root" on the box as the normal user, through sudo.
#
# GitHub holds no root key for the server (#1807, 14 Dec 2026); its key logs
# in as ubuntu, who has sudo. deploy-hetzner.sh talks to root@<box> in ~40
# places (plain ssh, `timeout N ssh`, rsync -e ssh). Rather than rewrite each,
# the Deploy workflow puts this file first on PATH as `ssh`. It changes a
# connection to root, and only that:
#   root@IP <cmd>      ->  ubuntu@IP sudo -n -H bash -c 'cd && <cmd>'
#   -l root IP <cmd>   ->  the same (how rsync names the user)
# Every other connection passes through to the real ssh untouched. Standard
# input passes through, so `ssh root@IP 'bash -s' <<EOF` still works, and
# rsync's remote half (`rsync --server …`) runs as root the same way.
set -euo pipefail

REAL_SSH="${SSH_AS_SUDO_REAL:-/usr/bin/ssh}"
TO_USER="${SSH_AS_SUDO_USER:-ubuntu}"

# ssh options that take a value (man ssh, SYNOPSIS).
takes_value() { case "$1" in -[BbcDEeFIiJLlmOoPpQRSWw]) return 0 ;; *) return 1 ;; esac; }

opts=() user="" host="" i=0
args=("$@")
while [ $i -lt ${#args[@]} ]; do
  a="${args[$i]}"
  if [ -n "$host" ]; then break; fi
  if [ "$a" = "--" ]; then i=$((i + 1)); continue; fi
  if [ "${a:0:1}" = "-" ]; then
    if [ "$a" = "-l" ]; then
      user="${args[$((i + 1))]:-}"; i=$((i + 2)); continue
    fi
    if takes_value "$a"; then
      opts+=("$a" "${args[$((i + 1))]:-}"); i=$((i + 2)); continue
    fi
    opts+=("$a"); i=$((i + 1)); continue
  fi
  host="$a"; i=$((i + 1))
done
cmd=("${args[@]:$i}")

if [ "${host%%@*}" != "$host" ]; then user="${host%%@*}"; host="${host#*@}"; fi

if [ "$user" != "root" ]; then
  exec "$REAL_SSH" "$@"
fi
if [ ${#cmd[@]} -eq 0 ]; then
  echo "ssh-as-sudo: an interactive root login is not offered; give a command" >&2
  exit 2
fi

# ssh joins the command words with spaces and the remote shell reads them;
# keep that, then hand the whole line to root's bash, quoted once.
line="${cmd[*]}"
exec "$REAL_SSH" "${opts[@]}" "$TO_USER@$host" "sudo -n -H bash -c $(printf '%q' "cd && $line")"
