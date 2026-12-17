#!/usr/bin/env bash
# test-ssh-as-sudo.sh — the wrapper rewrites root connections and nothing else.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
# A fake ssh that records its arguments, one per line, then runs the remote
# line locally (as the caller) so quoting is tested end to end.
cat > "$tmp/fake-ssh" <<'FAKE'
#!/usr/bin/env bash
printf '%s\n' "$@" > "$SSH_LOG"
last="${!#}"
[ -n "${FAKE_NORUN:-}" ] || case "$last" in sudo\ -n\ -H\ bash\ -c\ *) eval "${last#sudo -n -H }" ;; esac
FAKE
chmod +x "$tmp/fake-ssh"
export SSH_AS_SUDO_REAL="$tmp/fake-ssh" SSH_LOG="$tmp/log" HOME="$tmp"
w="$here/ssh-as-sudo.sh"
pass=0
ok() { pass=$((pass + 1)); }
fail() { echo "FAIL: $1"; cat "$SSH_LOG"; exit 1; }

"$w" -o ConnectTimeout=10 root@1.2.3.4 "echo 'hi there' > $tmp/out"
grep -qx 'ubuntu@1.2.3.4' "$SSH_LOG" || fail "root@ becomes ubuntu@"
grep -qx 'ConnectTimeout=10' "$SSH_LOG" || fail "options kept"
[ "$(cat "$tmp/out")" = "hi there" ] && ok || fail "quoted command runs intact"

FAKE_NORUN=1 "$w" -l root 1.2.3.4 rsync --server -logDtpre.iLsfxC . /opt/x/
grep -qx 'ubuntu@1.2.3.4' "$SSH_LOG" && ! grep -qx -- '-l' "$SSH_LOG" && ok || fail "rsync's -l root form"

out=$(echo 'echo from-stdin' | "$w" root@1.2.3.4 'bash -s')
[ "$out" = "from-stdin" ] && ok || fail "stdin reaches the remote bash"

"$w" ubuntu@1.2.3.4 'sudo systemctl restart x'
[ "$(tail -1 "$SSH_LOG")" = "sudo systemctl restart x" ] && grep -qx 'ubuntu@1.2.3.4' "$SSH_LOG" && ok || fail "non-root passes through"

"$w" root@1.2.3.4 2>/dev/null && fail "interactive root refused" || ok

"$w" root@1.2.3.4 "a=\$(printf '%s' \"x y\"); echo \"\$a\" > $tmp/out2"
[ "$(cat "$tmp/out2")" = "x y" ] && ok || fail "nested quotes and \$()"

echo "ssh-as-sudo: $pass passed"
