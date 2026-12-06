#!/usr/bin/env bash
# Box-side (root): read, test, switch on or off sealed builds for ONE runner unit.
#   sealed-builds-ctl.sh read
#   sealed-builds-ctl.sh test <unit>   # one agent build inside the container, as that unit runs it
#   sealed-builds-ctl.sh on   <unit>   # drop-in + .on flag, then drain-restart
#   sealed-builds-ctl.sh off  <unit>   # drop-in removed, then drain-restart
#   sealed-builds-ctl.sh memory <unit>             # read: what the builder holds and what bounds it
#   RUNS="9" sealed-builds-ctl.sh memory-set <unit>  # ceiling in GiB; the builder gives first
#   sealed-builds-ctl.sh memory-clear <unit>       # undo memory-set
#   sealed-builds-ctl.sh stop-idle <unit>          # stop sealed sessions with no open run (RUNS=dry lists only)
# Prints verdicts only, never a secret (public Action logs).
set -uo pipefail
MODE="${1:-read}"; UNIT="${2:-loki-box-runner}"; UNIT="${UNIT%.service}"
STATE=/etc/loki/sealed-builds
unit_user() { systemctl show -p User --value "$UNIT.service"; }
unit_home() { getent passwd "$(unit_user)" | cut -d: -f6; }
unit_envfile() { systemctl show -p EnvironmentFiles --value "$UNIT.service" | awk '{print $1}'; }
restart() {
  r="loki-runner-restart-${UNIT//@/-}"
  systemctl stop "$r.service" 2>/dev/null || true; systemctl reset-failed "$r.service" 2>/dev/null || true
  systemd-run --unit="$r" --collect --quiet /bin/bash /opt/loki/runner/scripts/drain-and-restart-runner.sh "$UNIT" && echo "✓ $UNIT drain-then-restart scheduled"
}
ensure_image() { # <user> <home>
  local t=/tmp/loki-agent-image.tar
  CONTAINERS_STORAGE_CONF=/opt/loki/agent-image/storage.conf podman save -q -o "$t" loki-agent:latest 2>&1 | tail -2
  chmod 644 "$t"
  systemd-run --wait --pipe --quiet -p User="$1" -p Environment=XDG_RUNTIME_DIR="$2/.run" -p Environment=HOME="$2" \
    podman load -q -i "$t" 2>&1 | grep -v level= | tail -2
  rm -f "$t"
}
# Forget podman's runtime state when it was written before this boot. Prints
# the shell that does it for home $1; used at runner start and by reset-runtime.
runtime_reset_cmd() {
  printf '%s' "b=\$(cat /proc/sys/kernel/random/boot_id); [ \"\$(cat $1/.run/.boot-id 2>/dev/null)\" = \"\$b\" ] || { rm -rf $1/.run/containers $1/.run/libpod; echo \"\$b\" > $1/.run/.boot-id; echo reset; }"
}

# memory_set_decision <held bytes> <ceiling GiB> [force] — apply | refuse:<why>.
# Pure, pinned by test-sealed-builds-memory.sh. A ceiling below what the
# builder holds makes the kernel stop sessions the moment it is set; that is
# never done by accident, only with "force".
memory_set_decision() {
  local held="${1:-0}" gib="${2:-}" force="${3:-}"
  case "$gib" in ''|*[!0-9]*) echo "refuse:the ceiling is a whole number of GiB"; return ;; esac
  if [ "$gib" -lt 2 ] || [ "$gib" -gt 64 ]; then echo "refuse:the ceiling is between 2 and 64 GiB"; return; fi
  case "$held" in ''|*[!0-9]*) held=0 ;; esac
  # A quarter GiB of room, so the write itself does not push a session over.
  if [ $((gib * 1073741824)) -lt $((held + 268435456)) ] && [ "$force" != force ]; then
    echo "refuse:the builder holds more than that now, so sessions would be stopped at once"; return
  fi
  echo apply
}
# What "the builder gives first" means to the kernel: when the whole box is out
# of memory it stops the process with the highest score. 300 puts a sandbox
# ahead of a site or the gateway of the same size, and behind nothing of ours.
BUILDER_OOM_ADJ=300
# unit_procs <cgroup dir> — every pid in the unit, its sub-cgroups included.
# The unit's own cgroup.procs is empty once the runner delegates a subgroup
# (DelegateSubgroup=runner, lane cgroups): every reader goes through this.
unit_procs() {
  [ -d "$1" ] || return 0
  find "$1" -name cgroup.procs -exec cat {} + 2>/dev/null
}
set_builder_oom_adj() { # <value>: every process the unit holds now
  local cg p n=0
  cg="/sys/fs/cgroup$(systemctl show -p ControlGroup --value "$UNIT.service")"
  for p in $(unit_procs "$cg"); do
    echo "$1" > "/proc/$p/oom_score_adj" 2>/dev/null && n=$((n + 1))
  done
  echo "$n"
}
memory_report() {
  systemctl show "$UNIT.service" -p MemoryCurrent -p MemorySwapCurrent -p MemoryHigh -p MemoryMax 2>/dev/null \
    | awk -F= '$2 ~ /^[0-9]+$/ {printf "  %s=%.1fGiB\n", $1, $2/1073741824; next} {printf "  %s=%s\n", $1, $2}'
  awk '/MemTotal|MemAvailable|SwapTotal|SwapFree/ {printf "  box %s %.1f GiB\n", $1, $2/1048576}' /proc/meminfo
  echo "  stopped for memory since boot: $(journalctl -k -b --no-pager 2>/dev/null | grep -ci 'out of memory')"
}

# between_tasks <container> <containers with an open run, one a line> <age s> <fresh s>
# — stop | open-run | fresh. Pure, pinned by test-sealed-builds-memory.sh.
between_tasks() {
  grep -qx -- "$1" <<<"$2" && { echo open-run; return; }
  [ "${3:-0}" -lt "$4" ] 2>/dev/null && { echo fresh; return; }
  echo stop
}

if [ -n "${SEALED_CTL_LIB_ONLY:-}" ]; then return 0 2>/dev/null || exit 0; fi

case "$MODE" in
stop-idle)
  # Free memory without touching work: stop the sealed sessions (fc-ws-*) whose
  # project has NO open run in Loki's database, i.e. sessions between tasks.
  # An agent mid-task always has an open run, even one that prints nothing
  # while it waits on CI. Bytes are not the signal: on 2026-11-12 eight
  # sessions at their prompt each relayed 3 to 10 KB a minute through podman.
  # A session younger than FRESH_SECS is left alone (its run may not be
  # recorded yet). RUNS="dry" lists without stopping. About 1 GiB each; the
  # runner reopens a session on the next message to that project.
  FRESH_SECS="${FRESH_SECS:-900}"
  U="$(unit_user)"; H="$(unit_home)"
  CG="/sys/fs/cgroup$(systemctl show -p ControlGroup --value "$UNIT.service")"
  open_tabs="$(sudo -u postgres psql -d "${LOKI_DB:-loki}" -qtAX -c "SELECT DISTINCT COALESCE(payload->>'sessionTab', project_key) FROM orchestration_runs WHERE finished_at IS NULL AND started_at > NOW() - INTERVAL '12 hours'" </dev/null 2>/dev/null)" \
    || { echo "✗ could not read open runs: nothing stopped"; exit 1; }
  keep="$(printf '%s\n' "$open_tabs" | while read -r t; do [ -n "$t" ] && printf 'fc-ws-%s\n' "$(printf '%s' "runner:$t" | sha256sum | cut -c1-24)"; done)"
  echo "open runs in: $(printf '%s\n' "$open_tabs" | grep -c .) projects or lanes"
  echo "before:"; memory_report
  for p in $(unit_procs "$CG"); do
    [ "$(cat "/proc/$p/comm" 2>/dev/null)" = podman ] || continue
    n="$(tr '\0' ' ' < "/proc/$p/cmdline" 2>/dev/null | grep -oE -- '--name fc-ws-[0-9a-f]+' | head -1 | cut -d' ' -f2)"
    [ -n "$n" ] || continue
    age="$(ps -o etimes= -p "$p" 2>/dev/null | tr -d ' ')"
    verdict="$(between_tasks "$n" "$keep" "${age:-0}" "$FRESH_SECS")"
    if [ "$verdict" != stop ]; then echo "keep $n ($verdict)"; continue; fi
    if [ "${RUNS:-}" = dry ]; then echo "would stop $n (no open run, ${age}s old)"; continue; fi
    echo "stopping $n (no open run, ${age}s old)"
    systemd-run --wait --pipe --quiet -p User="$U" -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" podman stop -t 10 "$n" 2>&1 | grep -v level= | tail -1
  done
  sleep 5; echo "after:"; memory_report ;;
memory)
  # Read-only. What the builder holds, what bounds it, what the box has left.
  echo "$UNIT:"; memory_report ;;
memory-set)
  # RUNS="<ceiling GiB> [force]". The builder gets a ceiling (sealed sessions
  # live in this unit's cgroup, src/lib/agent-execution/sandbox.ts) and is the
  # first to give when the whole box runs out. Nothing is restarted.
  set -- $RUNS; gib="${1:-}"; force="${2:-}"
  held="$(systemctl show -p MemoryCurrent --value "$UNIT.service" 2>/dev/null)"
  verdict="$(memory_set_decision "$held" "$gib" "$force")"
  if [ "$verdict" != apply ]; then
    echo "✗ not set: ${verdict#refuse:}"; echo "$UNIT:"; memory_report; exit 1
  fi
  # A ceiling only. No MemoryHigh below it: at the moment this is set the
  # builder usually holds close to the ceiling, and a "high" mark under what
  # it holds would slow every session at once, which nobody asked for.
  systemctl set-property "$UNIT.service" "MemoryMax=${gib}G" MemoryHigh=infinity || { echo "✗ systemd refused the ceiling"; exit 1; }
  mkdir -p "/etc/systemd/system/$UNIT.service.d"
  printf '# Written by sealed-builds-ctl.sh memory-set. New agent processes inherit it.\n[Service]\nOOMScoreAdjust=%s\n' "$BUILDER_OOM_ADJ" \
    > "/etc/systemd/system/$UNIT.service.d/20-oom-first.conf"
  systemctl daemon-reload
  echo "✓ $UNIT: ceiling ${gib}G; $(set_builder_oom_adj "$BUILDER_OOM_ADJ") running processes marked to give first"
  echo "$UNIT:"; memory_report ;;
memory-clear)
  systemctl set-property "$UNIT.service" MemoryMax=infinity MemoryHigh=infinity
  rm -f "/etc/systemd/system/$UNIT.service.d/20-oom-first.conf"; systemctl daemon-reload
  echo "✓ $UNIT: no ceiling; $(set_builder_oom_adj 0) running processes back to the default"
  echo "$UNIT:"; memory_report ;;
reset-runtime)
  # By hand, for a runner that is already up after a reboot: same reset the
  # unit runs before it starts. Nothing is removed when the state is from this boot.
  U="$(unit_user)"; H="$(unit_home)"
  out="$(systemd-run --wait --pipe --quiet -p User="$U" -p Environment=HOME="$H" /bin/sh -c "$(runtime_reset_cmd "$H")" 2>&1)"
  [ "$out" = reset ] && echo "✓ stale podman runtime state removed for $U" || echo "runtime state is from this boot; nothing removed ${out:+($out)}"
  systemd-run --wait --pipe --quiet -p User="$U" -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" podman ps -a --format '  {{.Names}} {{.Status}}' 2>&1 | grep -v level= | head -20 ;;
matrix)
  command -v crun >/dev/null || apt-get install -y -qq crun >/dev/null 2>&1; echo "crun: $(crun --version 2>/dev/null | head -1 || echo absent)"
  U="$(unit_user)"; H="$(unit_home)"; mkdir -p "$H/.run"; chown "$U:$U" "$H/.run"
  ensure_image "$U" "$H"
  for nnp in yes no; do for rt in runsc crun; do for cg in disabled enabled; do
    extra=""; [ "$rt" = runsc ] && extra="--runtime-flag ignore-cgroups"
    o="$(systemd-run --wait --pipe --quiet -p User="$U" -p NoNewPrivileges=$nnp -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" \
      podman run --rm --userns=keep-id --cgroups=$cg --runtime $rt $extra --network slirp4netns --security-opt no-new-privileges --cap-drop ALL \
      --mount "type=bind,src=$H,dst=$H" loki-agent:latest bash -c 'echo OK uid=$(id -u) $(cat /opt/loki/app/.env >/dev/null 2>&1 && echo LEAK || echo sealed)' 2>&1 | grep -v level=warn | tail -1 | cut -c1-140)"
    echo "nnp=$nnp rt=$rt cgroups=$cg -> $o"
  done; done; done ;;
diag)
  # Runner journal for the given run ids + gemini under a real PTY inside the
  # sealed container, with and without -t. RUNS: space-separated ids (env).
  U="$(unit_user)"; H="$(unit_home)"; EF="$(unit_envfile)"
  echo "unit env: $(systemctl show -p Environment --value "$UNIT.service" | tr ' ' '\n' | grep -o '^LOKI_[A-Z_]*=[a-z0-9]*' | tr '\n' ' ')"
  echo "runner version: $(cat /opt/loki/runner/package.json 2>/dev/null | grep -m1 '"version"')"
  echo "gemini on host: $(sudo -u "$U" bash -lc 'gemini --version' 2>&1 | tail -1); ~/.gemini: $(ls -A "$H/.gemini" 2>/dev/null | tr '\n' ' ' | cut -c1-200)"
  echo "GEMINI_API_KEY in env file: $([ -n "$EF" ] && grep -q '^GEMINI_API_KEY=.' "$EF" && echo yes || echo no)"
  echo "--- journal (masked) ---"
  pat="$(echo "${RUNS:-x}" | tr ' ' '|')"
  journalctl -u "$UNIT" --since "-4h" --no-pager -o short-iso 2>/dev/null | grep -Ei "$pat|gemini|antigravity|sandbox|podman|never accepted" \
    | sed -E 's/[A-Za-z0-9_-]{28,}/<masked>/g' | cut -c1-400 | tail -120
  echo "--- PTY repro ---"
  # As the unit runs it: the drop-in's OCI runtime, not the installer's reading.
  RT=""; systemctl show -p Environment --value "$UNIT.service" | grep -q 'LOKI_SANDBOX_OCI_RUNTIME=runsc' && RT="--runtime runsc --runtime-flag ignore-cgroups"
  proj="$H/.sealed-test"; mkdir -p "$proj"; echo "# sealed test" > "$proj/README.md"; chown -R "$U:$U" "$proj"; mkdir -p "$H/.run"; chown "$U:$U" "$H/.run"
  ensure_image "$U" "$H"
  chmod 755 /tmp/sealed-pty-probe.py
  keyenv=(); [ -n "$EF" ] && k="$(set -a; . "$EF" 2>/dev/null; printf %s "${GEMINI_API_KEY:-}")" && [ -n "$k" ] && keyenv=(-p "Environment=GEMINI_API_KEY=$k")
  for tflag in "-it"; do
    echo "podman run $tflag ($RT):"
    systemd-run --wait --pipe --quiet -p User="$U" -p NoNewPrivileges=no -p WorkingDirectory="$proj" \
      -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" -p Environment=PATH=/usr/local/bin:/usr/bin:/bin "${keyenv[@]}" -p 'Environment="PROBE_PROMPT=Run the shell command sleep 8, then list the files here, then append a haiku to README.md."' \
      python3 /tmp/sealed-pty-probe.py 50 -- podman run --rm $tflag --userns=keep-id $RT --workdir "$proj" \
        --mount "type=bind,src=$H,dst=$H" --network slirp4netns --pids-limit 512 --security-opt no-new-privileges --cap-drop ALL \
        --env TERM=xterm-256color --env "HOME=$H" --env "PATH=$H/.local/bin:$H/.npm-global/bin:/usr/local/bin:/usr/bin:/bin" --env GEMINI_API_KEY \
        loki-agent:latest gemini --skip-trust --yolo 2>&1 | sed -E 's/[A-Za-z0-9_-]{32,}/<masked>/g'
  done ;;
runs-db)
  # Read-only. The project's last runs and its stored handoff, from Loki's own
  # database: why a run that the agent finished stays open. RUNS: a project key.
  # Prints states, times, payload keys and the handoff's status line only.
  P="${RUNS:-}"
  case "$P" in ""|*[!a-z0-9-]*) echo "✗ runs must be one project key, or open"; exit 1 ;; esac
  q() { sudo -u postgres psql -d "${LOKI_DB:-loki}" -qtAX -F ' | ' -c "$1" </dev/null 2>&1 | sed -E 's/[A-Za-z0-9_-]{28,}/<masked>/g' | cut -c1-300; }
  if [ "$P" = open ]; then
    echo "--- every open run (project, lane, adapter, started, delivered, last beat) ---"
    q "SELECT project_key, coalesce(payload->>'sessionTab','-'), adapter, state, to_char(started_at,'MM-DD HH24:MI'), coalesce(payload->>'deliveredAt','-'), coalesce(payload->>'lastBeatAt','-') FROM orchestration_runs WHERE finished_at IS NULL ORDER BY started_at"
    exit 0
  fi
  echo "--- last runs of $P ---"
  q "SELECT left(id::text,8), adapter, state, coalesce(outcome,'-'), to_char(started_at,'HH24:MI:SS'), coalesce(to_char(finished_at,'HH24:MI:SS'),'open'), coalesce(payload->>'deliveredAt','no deliveredAt'), coalesce(payload->>'sessionTab','-'), left(coalesce(summary::text,''),80) FROM orchestration_runs WHERE project_key='$P' ORDER BY started_at DESC LIMIT 6"
  echo "--- payload keys of the newest ---"
  q "SELECT string_agg(k, ' ') FROM (SELECT jsonb_object_keys(payload::jsonb) k FROM orchestration_runs WHERE project_key='$P' ORDER BY started_at DESC LIMIT 1) x"
  echo "--- stored session of $P ---"
  q "SELECT tab_name, session_status, to_char(session_updated_at,'HH24:MI:SS'), to_char(ready_at,'HH24:MI:SS'), agent_running, left(coalesce(session_done::text,''),100), coalesce(session_block_reason,'-') FROM project_states WHERE project_key ILIKE '%$P%' OR tab_name ILIKE '%$P%' LIMIT 5" ;;
agent-probe)
  # Read-only, about one cent. Open ONE agent CLI (RUNS: claude|codex|cursor-agent|
  # grok|gemini) in a sealed container the way the runner does, as the unit's
  # user, with the credentials sandbox.ts passes through (names listed, values
  # never printed), send "Reply with the single word PONG" and print the masked
  # screen. Answers "is this agent really out of quota?" from the agent's own
  # words: on 2026-11-12 the runner refused claude 16 times in 8 minutes and
  # grok once, "usage limit is exhausted", and kept no screen to show why.
  A="${RUNS:-}"
  case "$A" in claude|codex|cursor-agent|grok|gemini) ;; *) echo "✗ runs must be one agent: claude codex cursor-agent grok gemini"; exit 1 ;; esac
  U="$(unit_user)"; H="$(unit_home)"; EF="$(unit_envfile)"
  RT=""; systemctl show -p Environment --value "$UNIT.service" | grep -q 'LOKI_SANDBOX_OCI_RUNTIME=runsc' && RT="--runtime runsc --runtime-flag ignore-cgroups"
  proj="$H/.sealed-test"; mkdir -p "$proj"; echo "# sealed test" > "$proj/README.md"; chown -R "$U:$U" "$proj"; mkdir -p "$H/.run"; chown "$U:$U" "$H/.run"
  ensure_image "$U" "$H"; chmod 755 /tmp/sealed-pty-probe.py
  props=(); envs=(); names=""
  for k in GEMINI_API_KEY GOOGLE_API_KEY ANTHROPIC_API_KEY CLAUDE_CODE_OAUTH_TOKEN OPENAI_API_KEY CURSOR_API_KEY XAI_API_KEY GROK_API_KEY OPENROUTER_API_KEY; do
    v="$([ -n "$EF" ] && (set -a; . "$EF" 2>/dev/null; printf %s "${!k:-}"))"
    [ -n "$v" ] || continue
    props+=(-p "Environment=$k=$v"); envs+=(--env "$k"); names="$names $k"
  done
  echo "agent: $A; credentials passed:${names:- none}; ~/.${A%%-*}: $(ls -A "$H/.${A%%-*}" 2>/dev/null | wc -l) entries"
  # One headless turn first (no terminal to negotiate): an agent out of quota
  # says so here in plain text.
  echo "--- headless: $A -p (first 25 lines, masked) ---"
  systemd-run --wait --pipe --quiet -p User="$U" -p NoNewPrivileges=no -p WorkingDirectory="$proj" \
    -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" -p Environment=PATH=/usr/local/bin:/usr/bin:/bin "${props[@]}" \
    timeout 120 podman run --rm --userns=keep-id $RT --workdir "$proj" \
      --mount "type=bind,src=$H,dst=$H" --network slirp4netns --pids-limit 512 --security-opt no-new-privileges --cap-drop ALL \
      --env "HOME=$H" --env "PATH=$H/.local/bin:$H/.npm-global/bin:/usr/local/bin:/usr/bin:/bin" "${envs[@]}" \
      loki-agent:latest bash -lc "$A -p 'Reply with the single word PONG and nothing else.' </dev/null" 2>&1 \
    | grep -v 'level=warn\|WARN\[' | sed -E 's/[A-Za-z0-9_-]{28,}/<masked>/g' | head -25
  echo "--- interactive, as the runner opens it ---"
  case "$A" in grok) cmd="grok --always-approve --no-alt-screen" ;; gemini) cmd="gemini --skip-trust --yolo" ;; *) cmd="$A" ;; esac
  systemd-run --wait --pipe --quiet -p User="$U" -p NoNewPrivileges=no -p WorkingDirectory="$proj" \
    -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" -p Environment=PATH=/usr/local/bin:/usr/bin:/bin "${props[@]}" \
    python3 /tmp/sealed-pty-probe.py "${PSECS:-40}" -- podman run --rm -it --userns=keep-id $RT --workdir "$proj" \
      --mount "type=bind,src=$H,dst=$H" --network slirp4netns --pids-limit 512 --security-opt no-new-privileges --cap-drop ALL \
      --env TERM=xterm-256color --env "HOME=$H" --env "PATH=$H/.local/bin:$H/.npm-global/bin:/usr/local/bin:/usr/bin:/bin" "${envs[@]}" \
      loki-agent:latest bash -lc "$cmd" 2>&1 | sed -E 's/[A-Za-z0-9_-]{28,}/<masked>/g' | tail -90 ;;
stop-sealed)
  # Stop the unit's sealed agent containers (fc-ws-*) so a waiting restart can
  # proceed. Only for a stuck session; the runner sees the PTY exit and closes
  # the run as Failed with the cause (and salvages its work into a draft PR).
  U="$(unit_user)"; H="$(unit_home)"
  for c in $(systemd-run --wait --pipe --quiet -p User="$U" -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" podman ps --format '{{.Names}}' 2>/dev/null | grep '^fc-ws-'); do
    echo "stopping $c"
    systemd-run --wait --pipe --quiet -p User="$U" -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" podman stop -t 10 "$c" 2>&1 | grep -v level= | tail -1
  done
  journalctl -t loki-drain --since -30min --no-pager -o short-iso 2>/dev/null | tail -5 ;;
launch-check)
  # The real launch path, as the unit runs it: its user, env file, drop-in env.
  U="$(unit_user)"; EF="$(unit_envfile)"
  envp=(); for kv in $(systemctl show -p Environment --value "$UNIT.service"); do envp+=(-p "Environment=$kv"); done
  [ -n "$EF" ] && envp+=(-p "EnvironmentFile=$EF")
  install -m 644 /tmp/sealed-launch-check.ts /opt/loki/runner/scripts/hetzner/sealed-launch-check.ts
  systemd-run --wait --pipe --quiet -p User="$U" -p NoNewPrivileges=no -p WorkingDirectory=/opt/loki/runner "${envp[@]}" \
    /opt/loki/runner/node_modules/.bin/tsx scripts/hetzner/sealed-launch-check.ts ${RUNS:-gemini grok cursor} 2>&1 \
    | grep -v level= | sed -E 's/[A-Za-z0-9_-]{32,}/<masked>/g'
  rc=${PIPESTATUS[0]}; echo "exit: $rc"; exit "$rc" ;;
clean-dead)
  # Remove Exited sealed containers the runtime could not delete (leaked gVisor
  # overlay mount). Root unmounts the leftover merged dir, then podman forgets it.
  U="$(unit_user)"; H="$(unit_home)"
  asu() { systemd-run --wait --pipe --quiet -p User="$U" -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" "$@" 2>&1 | grep -v -e level= -e '^WARN' ; return 0; }
  echo "before:"; asu podman ps -a --format '  {{.Names}} {{.Status}}'
  for c in $(asu podman ps -a --format '{{.Names}} {{.Status}}' | awk '$1 ~ /^fc-ws-/ && $2 == "Exited" {print $1}'); do
    echo "dead: $c"
    asu podman rm -f "$c" | tail -2
    asu podman container exists "$c"; asu podman ps -a --format '{{.Names}}' | grep -qx "$c" || { echo "  removed"; continue; }
    for m in $(awk '{print $2}' /proc/mounts | grep "$H/.local/share/containers/storage/overlay/.*/merged"); do umount -l "$m" 2>/dev/null && echo "  unmounted $m"; done
    asu podman rm -f "$c" | tail -2
    asu podman ps -a --format '{{.Names}}' | grep -qx "$c" && { echo "  still there; forgetting its storage"; asu podman rm --storage "$c" | tail -2; }
  done
  echo "after:"; asu podman ps -a --format '  {{.Names}} {{.Status}}' ;;
activity)
  # Read-only. What the drain sees for each agent process of the unit
  # (drain-and-restart-runner.sh counts every sealed session, and every agent
  # that is not Claude, as working for as long as it is open), beside what
  # the process actually read and wrote over a minute. An idle session at its
  # prompt and a working one should differ here; this prints the numbers so
  # the drain's rule can rest on them. Prints pids, kinds and byte counts only.
  CG="/sys/fs/cgroup$(systemctl show -p ControlGroup --value "$UNIT.service")"
  SECS="${ASECS:-60}"
  snap() {
    for p in $(unit_procs "$CG"); do
      c="$(cat "/proc/$p/comm" 2>/dev/null || true)"
      case "$c" in claude|hermes|codex|cursor-agent|grok|gemini|podman) ;; *) continue ;; esac
      if [ "$c" = podman ]; then
        n="$(tr '\0' ' ' < "/proc/$p/cmdline" 2>/dev/null | grep -oE -- '--name fc-ws-[0-9a-f]+' | head -1 | cut -d' ' -f2)"
        [ -n "$n" ] || continue
        c="sealed:$n"
      fi
      echo "$p $c $(awk '/^rchar/{r=$2} /^wchar/{w=$2} END{print r+0, w+0}' "/proc/$p/io" 2>/dev/null)"
    done
  }
  a="$(snap)"; sleep "$SECS"; b="$(snap)"
  echo "agent processes in $UNIT: $(printf '%s\n' "$a" | grep -c .)"
  echo "pid kind age_s claude_status read_bytes written_bytes  (bytes over ${SECS}s)"
  printf '%s\n' "$a" | while read -r p c r w; do
    [ -n "$p" ] || continue
    after="$(printf '%s\n' "$b" | awk -v p="$p" '$1==p{print $3, $4}')"
    [ -n "$after" ] || { echo "$p $c ended"; continue; }
    h="$({ tr '\0' '\n' < "/proc/$p/environ"; } 2>/dev/null | sed -n 's/^HOME=//p' | head -1)"
    st="$(sed -n 's/.*"status"[[:space:]]*:[[:space:]]*"\([a-z_]*\)".*/\1/p' "$h/.claude/sessions/$p.json" 2>/dev/null | head -1)"
    echo "$p $c $(ps -o etimes= -p "$p" 2>/dev/null | tr -d ' ') ${st:-none} $(( ${after% *} - r )) $(( ${after#* } - w ))"
  done
  journalctl -t loki-drain --since -10min --no-pager -o short-iso 2>/dev/null | tail -2 ;;
containers)
  U="$(unit_user)"; H="$(unit_home)"
  systemd-run --wait --pipe --quiet -p User="$U" -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" podman ps -a --format '  {{.Names}} {{.Status}} {{.Created}}' 2>&1 | grep -v level= ;;
journal)
  pat="$(echo "${RUNS:-x}" | tr ' ' '|')"
  { journalctl -u "$UNIT" --since "-1h" --no-pager -o short-iso; journalctl -t loki-drain --since "-1h" --no-pager -o short-iso; } 2>/dev/null | sort | grep -Ei "$pat" \
    | sed -E 's/[A-Za-z0-9_-]{28,}/<masked>/g' | cut -c1-400 | tail -${JTAIL:-600} || true ;;
worktree)
  # Read-only: branch, status and diff of the run worktrees named in RUNS.
  H="$(unit_home)"
  for r in ${RUNS:-}; do
    ls -d "$H"/.loki/worktrees/*"$r"* 2>/dev/null | sed 's/^/  dir: /'
    for d in $(find "$H/.loki/worktrees" "$H/dev" -maxdepth 4 -name .git -printf '%h\n' 2>/dev/null); do
      b="$(sudo -u "$(unit_user)" git -C "$d" -c safe.directory='*' branch --show-current 2>/dev/null)"
      case "$d $b" in *"$r"*) ;; *) continue ;; esac
      echo "=== $d"
      sudo -u "$(unit_user)" git -C "$d" -c safe.directory='*' log -1 --format='head: %h %s' 2>&1
      sudo -u "$(unit_user)" git -C "$d" -c safe.directory='*' status -sb 2>&1 | head -20
      sudo -u "$(unit_user)" git -C "$d" -c safe.directory='*' diff HEAD 2>&1 | head -200
    done
  done ;;
read)
  echo "reading:  $(tr '\n' ' ' < "$STATE" 2>/dev/null || echo none)"
  echo "runsc:    $(command -v runsc >/dev/null && runsc --version 2>/dev/null | head -1 || echo absent)"
  echo "podman:   $(podman --version 2>/dev/null || echo absent)"
  echo "image:    built=$(cat /opt/loki/agent-image/.built 2>/dev/null || echo no) want=$(sha256sum /opt/loki/runner/scripts/agent-image/Containerfile 2>/dev/null | cut -c1-12)"
  echo "on-flag:  $([ -f /etc/loki/sealed-builds.on ] && echo present || echo absent)"
  echo "units:"; systemctl list-units 'loki-box-runner*' --no-legend --plain | awk '{print "  "$1" "$4}'
  for u in $(systemctl list-units 'loki-box-runner*' --no-legend --plain | awk '{print $1}'); do
    echo "  $u user=$(systemctl show -p User --value "$u") sealed=$(systemctl show -p Environment --value "$u" | grep -o 'LOKI_EXECUTOR=[a-z]*' || echo unsealed)"
  done ;;
test)
  U="$(unit_user)"; H="$(unit_home)"; EF="$(unit_envfile)"
  [ -n "$U" ] && [ -d "$H" ] || { echo "✗ no user/home for $UNIT"; exit 1; }
  RT=""; grep -qx runsc "$STATE" 2>/dev/null && RT="--runtime runsc"
  CG="--cgroups=disabled"; [ -n "$RT" ] && CG="--runtime-flag ignore-cgroups"
  mkdir -p "$H/.run"; chown "$U:$U" "$H/.run"; chmod 700 "$H/.run"
  proj="$H/.sealed-test"; rm -rf "$proj"; mkdir -p "$proj"; echo "# sealed test" > "$proj/README.md"; chown -R "$U:$U" "$proj"
  keyarg=()
  [ -n "$EF" ] && [ -r "$EF" ] && k="$(set -a; . "$EF" 2>/dev/null; printf %s "${GEMINI_API_KEY:-}")" && [ -n "$k" ] && keyarg=(-p "Environment=GEMINI_API_KEY=$k")
  inner='echo "inside: $(cat /proc/1/comm 2>/dev/null) uid=$(id -u) host=$(hostname)"
for a in claude codex cursor-agent grok gemini opencode; do printf "  %-13s %s\n" $a "$(command -v $a || echo missing)"; done
if cat /opt/loki/app/.env >/dev/null 2>&1; then echo "  LEAK: /opt/loki/app/.env readable"; else echo "  ✓ /opt/loki/app/.env not readable"; fi
if cat /opt/loki/runner/.env >/dev/null 2>&1; then echo "  LEAK: runner .env readable"; else echo "  ✓ /opt/loki/runner/.env not readable"; fi
[ -n "${GEMINI_API_KEY:-}" ] && { o="$(timeout 150 gemini --skip-trust -p "Append the line sealed-ok to README.md, then reply DONE" --yolo 2>&1 | tail -3)"; echo "  agent said: $(printf %s "$o" | sed -E "s/[A-Za-z0-9_-]{24,}/<masked>/g" | tr "\n" " " | cut -c1-200)"; }
echo "  README now: $(tr "\n" "|" < README.md)"'
  # Rootless podman does not see root's shared store (0700, imageStores={}),
  # so hand the user its own copy of the image: root saves, the user loads.
  ensure_image "$U" "$H"
  echo "runtime: ${RT:-default (no runsc)} $CG; unit NoNewPrivileges=no (as the sealed drop-in sets it)"
  systemd-run --wait --pipe --quiet -p User="$U" -p NoNewPrivileges=no -p WorkingDirectory="$proj" \
    -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" "${keyarg[@]}" \
    podman run --rm --userns=keep-id $CG $RT --workdir "$proj" \
      --mount "type=bind,src=$H,dst=$H" --network slirp4netns --pids-limit 512 \
      --security-opt no-new-privileges --cap-drop ALL --env TERM=xterm-256color --env "HOME=$H" \
      --env "PATH=$H/.local/bin:$H/.npm-global/bin:/usr/local/bin:/usr/bin:/bin" --env GEMINI_API_KEY \
      loki-agent:latest bash -c "$inner" 2>&1 | sed -E 's/[A-Za-z0-9_-]{32,}/<masked>/g'
  echo "exit: ${PIPESTATUS[0]}"
  echo "images visible to $U:"; systemd-run --wait --pipe --quiet -p User="$U" -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" podman images --format '  {{.Repository}}:{{.Tag}}' 2>&1 | grep -v level= | head -5
  ls -ld /opt/loki /opt/loki/agent-image /opt/loki/agent-image/store /opt/loki/agent-image/store/overlay-images 2>&1 | awk '{print "  "$1" "$3" "$NF}'
  systemd-run --wait --pipe --quiet -p User="$U" -p Environment=XDG_RUNTIME_DIR="$H/.run" -p Environment=HOME="$H" podman info --format '  graphRoot={{.Store.GraphRoot}} imageStores={{json .Store.GraphOptions}}' 2>&1 | grep -v level= | head -3
  echo "user storage.conf: $([ -f "$H/.config/containers/storage.conf" ] && echo present || echo none); subuid: $(grep -c "^$U:" /etc/subuid)"
  echo "host README: $(tr '\n' '|' < "$proj/README.md")" ;;
on)
  grep -qx ready "$STATE" 2>/dev/null || { echo "✗ reading is not ready — refusing"; exit 1; }
  H="$(unit_home)"; U="$(unit_user)"; D="/etc/systemd/system/$UNIT.service.d"; mkdir -p "$D" "$H/.run"; chown "$U:$U" "$H/.run"; chmod 700 "$H/.run"
  ensure_image "$U" "$H"
  touch /etc/loki/sealed-builds.on
  { echo "[Service]"; echo "Environment=LOKI_EXECUTOR=sandbox"; echo "Environment=LOKI_SANDBOX_RUNTIME=podman"
    echo "NoNewPrivileges=no"; echo "Environment=XDG_RUNTIME_DIR=$H/.run"; grep -qx runsc "$STATE" && echo "Environment=LOKI_SANDBOX_OCI_RUNTIME=runsc"
    # $H/.run is a real directory, not a tmpfs, so podman's runtime state
    # outlives a reboot and podman then refuses every container ("current
    # system boot ID differs from cached boot ID"). After the power reset of
    # 2026-11-11 no sealed agent could start until someone deleted it by hand.
    echo "ExecStartPre=/bin/sh -c '$(runtime_reset_cmd "$H" | sed 's/\$/$$/g')'"; } > "$D/sealed.conf"
  systemctl daemon-reload; echo "✓ sealed drop-in for $UNIT"; restart ;;
off)
  rm -f "/etc/systemd/system/$UNIT.service.d/sealed.conf"; systemctl daemon-reload
  [ -z "$(ls /etc/systemd/system/loki-box-runner*.d/sealed.conf 2>/dev/null)" ] && rm -f /etc/loki/sealed-builds.on
  echo "✓ $UNIT unsealed"; restart ;;
esac
