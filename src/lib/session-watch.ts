/**
 * Whether a session is running a command it started, told by the session
 * itself in a file.
 *
 * A session waiting for its own verify prints nothing for as long as the
 * verify takes. On 2026-12-05 21:15 UTC the second DLE-11 lane was closed as
 * "gone quiet" while its full verify ran as a background job. The builder
 * could not know: a sealed session's processes are inside its sandbox and the
 * host sees none of them (desktop/src/main/session-liveness).
 *
 * So the session's own launch line starts a small watcher beside the agent.
 * Every 20 seconds it writes how many shells the agent has running (a tool
 * call or a background job is a shell the agent started) and since when, to
 * `~/.loki/session-live/<tab>`. A file is seen where a process list is not,
 * the same way the heavy-step waiter records are (lib/heavy-lock).
 *
 * Unknown is not "nothing running": no record, or one the watcher stopped
 * touching, gives no fact at all.
 */
import { sanitizeRunKey } from "@/lib/run-branches";

/** How often the watcher writes its record. */
export const SESSION_WATCH_EVERY_S = 20;
/** A record older than this was left by a watcher that is gone. */
export const SESSION_WATCH_FRESH_MS = 90_000;
/**
 * A command running longer than this no longer holds its session open: a dev
 * server somebody left on is not work in progress. Same ceiling as a run's
 * own (RUN_PROGRESS_MAX_MS).
 */
export const SESSION_COMMAND_MAX_MS = 6 * 60 * 60_000;

/** The record's file name for a tab, safe for a path. */
export const sessionWatchName = (tab: string) => sanitizeRunKey(tab);

/**
 * The watcher. Plain bash and /proc, no `ps` (the sealed image need not have
 * one). Arguments: the launch shell's pid, the record file, the interval.
 *
 * - The agent is every child of the launch shell but the watcher itself
 *   (and the launch shell too, once it has become the agent: a shell may
 *   replace itself with the last command of its line).
 * - A command is a shell (bash, sh, dash, zsh) whose parent is an agent.
 * - It ends, and removes its record, when the launch shell is gone or a
 *   zombie, so nothing is left running after the session.
 * - Where there is no /proc (macOS) it ends at once and writes nothing.
 *
 * No single quote may appear in it: the launch line passes it in one pair.
 */
export const SESSION_WATCH_SCRIPT = `top=$1; f=$2; every=\${3:-${SESSION_WATCH_EVERY_S}}
[ -r /proc/self/stat ] || exit 0
mkdir -p "\${f%/*}" 2>/dev/null
since=0
while sleep "$every"; do
  read -r l < "/proc/$top/stat" 2>/dev/null || break
  r=\${l##*) }
  [ "\${r%% *}" = Z ] && break
  c=\${l#*(}; c=\${c%)*}
  case "$c" in bash|sh|dash|zsh) agents=" ";; *) agents=" $top ";; esac
  n=0
  for s in /proc/[0-9]*/stat; do
    read -r l < "$s" 2>/dev/null || continue
    p=\${l%% *}; r=\${l##*) }; set -- $r
    [ "$2" = "$top" ] && [ "$p" != "$$" ] && agents="$agents$p "
  done
  for s in /proc/[0-9]*/stat; do
    read -r l < "$s" 2>/dev/null || continue
    p=\${l%% *}; c=\${l#*(}; c=\${c%)*}; r=\${l##*) }; set -- $r
    [ "$p" = "$$" ] && continue
    case "$agents" in *" $2 "*) case "$c" in bash|sh|dash|zsh) n=$((n+1));; esac;; esac
  done
  now=$(date +%s)
  if [ "$n" -gt 0 ]; then [ "$since" -gt 0 ] || since=$now; else since=0; fi
  echo "commands=$n since=$since at=$now" > "$f.tmp" && mv "$f.tmp" "$f"
done
rm -f "$f" "$f.tmp"`;

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * What goes in front of a session's launch command to start the watcher.
 *
 * A process of its own (`bash -c`), not a subshell: an interactive shell
 * keeps the terminal open on a descriptor of its own, a subshell inherits it,
 * and the terminal then never reports the session's end (measured: the PTY
 * stayed open after the agent exited). Its three standard streams go to
 * /dev/null for the same reason. The braces swallow the "[1] 4711" a shell
 * with job control prints for a background job.
 */
export function sessionWatchPrefix(recordFile: string, everySeconds = SESSION_WATCH_EVERY_S) {
  return `{ bash -c ${quote(SESSION_WATCH_SCRIPT)} _ "$$" ${quote(recordFile)} ${everySeconds} </dev/null >/dev/null 2>&1 & disown; } 2>/dev/null; `;
}

export type SessionCommands = {
  /** Shells the agent has running now. */
  commands: number;
  /** When the first of them was seen (ms), or null when none runs. */
  since: number | null;
};

/**
 * Read a watcher record. Null when it is malformed or was not touched for
 * SESSION_WATCH_FRESH_MS: then nothing is known. Pure.
 */
export function parseSessionCommands(
  text: string,
  touchedAtMs: number,
  now = Date.now(),
): SessionCommands | null {
  if (now - touchedAtMs > SESSION_WATCH_FRESH_MS) return null;
  const commands = Number(/(?:^|\s)commands=(\d+)/.exec(text)?.[1]);
  const since = Number(/(?:^|\s)since=(\d+)/.exec(text)?.[1]);
  if (!Number.isInteger(commands)) return null;
  return {
    commands,
    since: commands > 0 && Number.isInteger(since) && since > 0 ? since * 1000 : null,
  };
}

/**
 * Whether the record says the session is at work on a command: one runs, and
 * has not run for longer than SESSION_COMMAND_MAX_MS. Pure.
 */
export function sessionCommandRunning(record: SessionCommands | null, now = Date.now()): boolean {
  if (!record || record.commands <= 0) return false;
  return record.since === null || now - record.since < SESSION_COMMAND_MAX_MS;
}
