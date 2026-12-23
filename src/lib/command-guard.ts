/**
 * A heavy command may fail; the session it runs in stays (R137.6).
 *
 * On 23 Dec 2026 at 08:04 a production build inside a session reached the
 * memory limit of the builders' group. The kernel then stopped the whole
 * container: the AI tool, its conversation's process and the build. Two facts
 * make that hard to avoid from one side only:
 *
 *   - inside a sealed session the machine looks empty. gVisor's /proc/meminfo
 *     counts the session's own memory against the machine's total, so neither
 *     the build nor `free -m` can see the limit that will stop them;
 *   - outside, the builder sees the limit but not the session's processes.
 *
 * So the two halves talk through files under ~/.loki, as the session watcher
 * does (lib/session-watch). The session says what it holds, the builder says
 * what it may hold, and a guard inside the session warns at 80 % of that and,
 * at the limit, stops the heaviest command the AI tool started. Never the AI
 * tool. A heap cap alone would not do: Next's bundler allocates outside the
 * JavaScript heap.
 *
 * Only on a cloud builder's sealed sessions. On a person's own computer Loki
 * writes no allowance and stops nothing.
 */
import { sessionWatchName } from "@/lib/session-watch";

const GB = 1024 ** 3;
const MB = 1024 ** 2;

/** How often the guard looks; a bundler can take a gigabyte in two seconds. */
export const COMMAND_GUARD_EVERY_S = 1;
/** The share of the allowance at which the session and its owner are told. */
export const COMMAND_GUARD_WARN_PERCENT = 80;
/** A smaller command is not worth stopping: it is not what fills the session. */
export const COMMAND_GUARD_MIN_BYTES = 512 * MB;
/** Left free under the limit: what is allocated between two looks. */
export const ALLOWANCE_MARGIN_BYTES = 1 * GB;
/** What a session says it holds is used only when it is this fresh. */
const HELD_FRESH_MS = 30_000;
/** An event older than this was told before, or belongs to an earlier session. */
const EVENT_FRESH_MS = 5 * 60_000;

/** Whether this builder seals its sessions, so their limit is its own to keep. */
export function sealedSessions(env: Record<string, string | undefined> = process.env): boolean {
  return env.LOKI_EXECUTOR === "sandbox" && (env.LOKI_SANDBOX_RUNTIME ?? "").trim() === "podman";
}

export type CommandGuardFiles = { held: string; limit: string; event: string };

/** The three small files of one session, beside each other. */
export function commandGuardFiles(home: string, tab: string): CommandGuardFiles {
  const base = `${home.replace(/\/+$/, "")}/.loki/session-memory/${sessionWatchName(tab)}`;
  return { held: `${base}.held`, limit: `${base}.limit`, event: `${base}.event` };
}

/**
 * What a session may hold right now.
 *
 * What it holds, plus the room left under the tightest limit, minus a margin.
 * When the machine itself is short, no more than one session's own cap,
 * because above that Loki would stop the whole session (box-watch). A session
 * is never held to less than an equal share: when another one filled the
 * builder, it is the other one's command that has to go.
 */
export function sessionAllowanceBytes(input: {
  heldBytes: number;
  /** Free under the tightest limit, and in the machine; null when unknown. */
  roomBytes: number | null;
  capBytes: number;
  underPressure: boolean;
  /** The tightest limit, shared by this many sessions. */
  limitBytes: number | null;
  sessions: number;
}): number {
  const room = input.roomBytes === null ? null : Math.max(0, input.roomBytes);
  let allowed = room === null ? input.capBytes : input.heldBytes + room - ALLOWANCE_MARGIN_BYTES;
  if (input.underPressure) allowed = Math.min(allowed, input.capBytes);
  const share =
    input.limitBytes === null
      ? input.capBytes
      : Math.max(0, input.limitBytes - ALLOWANCE_MARGIN_BYTES) / Math.max(1, input.sessions);
  return Math.round(Math.max(allowed, Math.min(share, input.capBytes)));
}

/** "held=123 at=1766…" as the guard writes it; null when stale or malformed. */
export function parseHeld(text: string, now: number): number | null {
  const held = Number(/(?:^|\s)held=(\d+)/.exec(text)?.[1]);
  const at = Number(/(?:^|\s)at=(\d+)/.exec(text)?.[1]) * 1000;
  return Number.isFinite(held) && Number.isFinite(at) && now - at < HELD_FRESH_MS ? held : null;
}

export type CommandGuardEvent = {
  kind: "warned" | "stopped";
  heldBytes: number;
  limitBytes: number;
  /** The command as it was typed, shortened. */
  command: string;
  /** Seconds, as the guard wrote it: what makes this one event. */
  at: number;
};

export function parseGuardEvent(text: string, now: number): CommandGuardEvent | null {
  const m = /^kind=(warned|stopped) held=(\d+) limit=(\d+) at=(\d+) command=(.*)$/m.exec(text);
  if (!m) return null;
  const at = Number(m[4]);
  if (now - at * 1000 > EVENT_FRESH_MS) return null;
  return {
    kind: m[1] as CommandGuardEvent["kind"],
    heldBytes: Number(m[2]),
    limitBytes: Number(m[3]),
    command: commandName(m[5] ?? ""),
    at,
  };
}

/**
 * A command line as a person would name it: "next build", not the path of the
 * interpreter and the script. Only plain words are kept, so an address or a
 * token passed as an argument is never repeated.
 */
export function commandName(line: string): string {
  const script = (w: string) =>
    /\.[cm]?[jt]s$|\/\.bin\//.test(w)
      ? w
          .split("/")
          .pop()!
          .replace(/\.[cm]?js$/, "")
      : w;
  const words = line
    .trim()
    .split(/\s+/)
    .filter((w) => w && !w.startsWith("-") && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w));
  if (words[0]) words[0] = words[0].split("/").pop()!;
  const runner = /^(node|bun|deno|python3?|bash|sh|env|npx|tsx)$/;
  while (words.length > 1 && runner.test(words[0]!)) words.shift();
  const named = words.map(script);
  const name = named
    .slice(0, /^(run|exec)$/.test(named[1] ?? "") ? 3 : 2)
    .filter((w) => /^[\w@.:-]{1,40}$/.test(w))
    .join(" ");
  return name || "a command";
}

/**
 * The guard. Plain bash and /proc, like the session watcher; no process is
 * started while it looks. Arguments: the launch shell's pid, then the files
 * for what is held, what is allowed and what happened, then the interval.
 *
 * - Under gVisor /proc/meminfo counts this session alone. Elsewhere it is the
 *   whole machine's, so the processes are added up.
 * - The AI tool is the first program under the launch shell. A command is
 *   what a shell started by the AI tool runs. A command whose shell is gone
 *   hangs directly under the launch shell and started later than the AI tool.
 * - The words go to the command's own error output, where the AI tool reads
 *   them with the rest of the result. A tool that reads its commands through
 *   a socket cannot be reached that way; the builder tells it (box-watch).
 */
export const COMMAND_GUARD_SCRIPT = `top=$1; hf=$2; lf=$3; ef=$4; every=\${5:-${COMMAND_GUARD_EVERY_S}}; least=\${6:-${COMMAND_GUARD_MIN_BYTES}}
[ -r /proc/self/stat ] || exit 0
mkdir -p "\${hf%/*}" 2>/dev/null
rm -f "$lf" "$ef"
read -r v < /proc/version; case "$v" in *[gG][vV]isor*) own=1;; *) own=0;; esac
page=$(getconf PAGESIZE 2>/dev/null || echo 4096)
scan() {
  unset par mem kids com born; declare -gA par mem kids com born; sum=0
  for s in /proc/[0-9]*/stat; do
    read -r l < "$s" 2>/dev/null || continue
    p=\${l%% *}; c=\${l#*(}; c=\${c%)*}; r=\${l##*) }; set -- $r
    [ "$1" = Z ] && continue
    par[$p]=$2; com[$p]=$c; born[$p]=\${20}; mem[$p]=$((\${22}*page)); kids[$2]="\${kids[$2]} $p"
    sum=$((sum+\${22}*page))
  done
}
is_shell() { case "\${com[$1]}" in bash|sh|dash|zsh) return 0;; esac; return 1; }
tree() { list="$1"; todo="$1"; total=0
  while [ -n "$todo" ]; do next=""
    for q in $todo; do total=$((total+\${mem[$q]:-0})); [ -n "\${kids[$q]}" ] && { next="$next \${kids[$q]}"; list="$list \${kids[$q]}"; }; done
    todo=$next
  done
}
heaviest() { best=""; bestmem=0; agent=""
  for p in \${kids[$top]}; do
    is_shell "$p" && continue
    [ "\${com[$p]}" = sleep ] && continue
    if [ -z "$agent" ] || [ "\${born[$p]}" -lt "\${born[$agent]}" ]; then agent=$p; fi
  done
  cands=""; [ -n "$agent" ] || return
  for p in \${kids[$top]}; do is_shell "$p" || [ "$p" = "$agent" ] || cands="$cands $p"; done
  walk=" $agent:0"
  while [ -n "$walk" ]; do nextw=""
    for w in $walk; do p=\${w%:*}; sh=\${w#*:}
      for q in \${kids[$p]}; do
        if is_shell "$q"; then nextw="$nextw $q:1"
        elif [ "$sh" = 1 ]; then cands="$cands $q"
        else nextw="$nextw $q:0"; fi
      done
    done
    walk=$nextw
  done
  for p in $cands; do tree "$p"; [ "$total" -gt "$bestmem" ] && { best=$p; bestmem=$total; bestlist=$list; }; done
}
gb() { echo "$(($1/1073741824)).$((($1%1073741824)*10/1073741824)) GB"; }
line() { cmd=""; while IFS= read -r -d "" a; do cmd="$cmd$a "; done < "/proc/$1/cmdline" 2>/dev/null; cmd=\${cmd//$'\\n'/ }; }
told() { printf "kind=%s held=%s limit=%s at=%s command=%s\\n" "$1" "$held" "$limit" "$now" "\${cmd:0:300}" > "$ef.tmp" && mv "$ef.tmp" "$ef"; }
warned=0; n=0
while sleep "$every"; do
  read -r l < "/proc/$top/stat" 2>/dev/null || break
  r=\${l##*) }; [ "\${r%% *}" = Z ] && break
  if [ "$own" = 1 ]; then t=0; f=0
    while read -r k v _; do case "$k" in MemTotal:) t=$v;; MemFree:) f=$v;; esac; [ "$f" != 0 ] && break; done < /proc/meminfo
    held=$(((t-f)*1024))
  else scan; held=$sum; fi
  printf -v now "%(%s)T" -1
  n=$((n+1))
  if [ "$held" -gt 1073741824 ] || [ $((n%8)) = 1 ]; then echo "held=$held at=$now" > "$hf.tmp" && mv "$hf.tmp" "$hf"; fi
  limit=""; [ -r "$lf" ] && read -r l < "$lf" 2>/dev/null && limit=\${l#limit=} && limit=\${limit%% *}
  case "$limit" in ""|*[!0-9]*) continue;; esac
  [ "$held" -lt $((limit*60/100)) ] && warned=0
  if [ "$held" -ge "$limit" ]; then
    [ "$own" = 1 ] && scan
    heaviest
    [ -n "$best" ] && [ "$bestmem" -ge "$least" ] || continue
    line "$best"
    echo "[Loki] Stopped this command: the session held $(gb "$held") and may hold $(gb "$limit"). Only the command was stopped; the session goes on. Run it with less memory (one worker, fewer files), or push the branch and let the checks run it." >> "/proc/$best/fd/2" 2>/dev/null
    kill -TERM $bestlist 2>/dev/null; sleep 1; kill -KILL $bestlist 2>/dev/null
    told stopped; warned=1
  elif [ "$warned" = 0 ] && [ "$held" -ge $((limit*${COMMAND_GUARD_WARN_PERCENT}/100)) ]; then
    [ "$own" = 1 ] && scan
    heaviest
    [ -n "$best" ] && [ "$bestmem" -ge "$least" ] || continue
    line "$best"
    echo "[Loki] This session holds $(gb "$held") of the $(gb "$limit") it may have. At the limit Loki stops this command, not the session." >> "/proc/$best/fd/2" 2>/dev/null
    told warned; warned=1
  fi
done
rm -f "$hf" "$hf.tmp" "$lf" "$ef.tmp"`;

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** What goes in front of a launch command to start the guard: a process of
 *  its own with closed streams, for the reasons in sessionWatchPrefix. */
export function commandGuardPrefix(
  files: CommandGuardFiles,
  everySeconds: number = COMMAND_GUARD_EVERY_S,
  leastBytes: number = COMMAND_GUARD_MIN_BYTES,
): string {
  const args = [files.held, files.limit, files.event].map(quote).join(" ");
  return `{ bash -c ${quote(COMMAND_GUARD_SCRIPT)} _ "$$" ${args} ${everySeconds} ${leastBytes} </dev/null >/dev/null 2>&1 & disown; } 2>/dev/null; `;
}

/**
 * What a session's Node commands start with, unless the person or the project
 * set it: a capped JavaScript heap, and one worker for Next's build (it reads
 * its worker count from CIRCLE_NODE_TOTAL, less one; next/server/config-shared).
 */
export const SESSION_BUILD_ENV = `
export NODE_OPTIONS="\${NODE_OPTIONS:---max-old-space-size=3072}"
export CIRCLE_NODE_TOTAL="\${CIRCLE_NODE_TOTAL:-2}"
`;
