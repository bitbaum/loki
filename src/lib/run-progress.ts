/**
 * Run progress — the one signal that says "the agent is still working".
 *
 * A dispatch produced exactly three run events for a whole day of work:
 * dispatched, submitted, closed. Between "submitted" and "closed" — typically
 * 20–60 minutes — nothing was written anywhere, so every surface that read the
 * run (Feedback, Control) had to guess, and guessed "Queued", then "Not
 * running", while the agent was in fact busy. The runner owns the agent's PTY
 * and sees every byte it prints; that is the source of truth, and this module
 * is the contract between the runner that reports it and the surfaces that
 * read it.
 *
 * The runner beats at most once per RUN_PROGRESS_BEAT_MS, and only when the
 * PTY printed something since the last beat — a silent agent produces no
 * beats, so "no progress for RUN_PROGRESS_FRESH_MS" honestly means stalled.
 */
export const RUN_PROGRESS_BEAT_MS = 45_000;
/** A beat older than this no longer proves life: the phase turns from
 *  Working to Stalled. Same window the feedback phase always used for
 *  "prompt delivered, but nothing since". */
export const RUN_PROGRESS_FRESH_MS = 10 * 60_000;
/** Belt and braces: a run that keeps printing for longer than this is a
 *  runaway; the runner stops beating and the phase turns Stalled, which is
 *  the honest state for something a human has to look at. */
export const RUN_PROGRESS_MAX_MS = 6 * 60 * 60_000;
/**
 * Seconds into a run after which its silence can no longer be told from the
 * runner's own stop at RUN_PROGRESS_MAX_MS: five minutes before it, so a
 * last beat near the stop is read as "the runner stopped", not "the agent
 * did" (db/queries/orchestration-runs runIdleSql).
 */
export const RUN_PROGRESS_HORIZON_SECONDS = RUN_PROGRESS_MAX_MS / 1000 - 5 * 60;

/**
 * The least a beat must carry to count as work.
 *
 * "Printed something" was the whole test, and an agent idle at its prompt
 * still prints: a sealed session relayed 40 to 96 bytes a minute while it sat
 * at a ready prompt (measured on the box 2026-11-12 07:56 UTC, #1676). Every
 * such trickle beat refreshed lastProgressAt, so an idle session read as
 * working for hours and held its project's queue: two orangecat prompts
 * (08:10 and 09:21 Zurich) waited over an hour behind a session silent since
 * 06:17. A working agent prints kilobytes per beat (its spinner alone redraws
 * several times a second); a beat under this is a cursor, not work. A beat
 * that names a block is always counted: silence is its message.
 */
export const RUN_PROGRESS_MIN_BYTES = 512;

/**
 * How long a delivered run may go without a working beat before it stops
 * holding its project's lane (db/queries/orchestration-runs olderOpenRunSql)
 * and the reaper may close it. Unknown is not idle: a run with no beat at all
 * keeps its lane, and so does a run blocked on a question for a person.
 * Same half hour after which the drain stops counting a silent sealed session
 * as working (scripts/hetzner/drain-and-restart-runner.sh).
 */
export const RUN_IDLE_RELEASE_MINUTES = 30;

/**
 * How long work may wait before anything has started it: for a free place, for
 * its turn, or for a computer that is off. Waiting is not running, so none of
 * it counts against a run's time. The reaper, the project's line, a hold for a
 * place and the words a person reads all take the limit from here.
 */
export const RUN_WAIT_MAX_HOURS = 24;

/** What a run that waited all that time says. Nothing was done, so it can go again. */
export const RUN_NEVER_STARTED_SENTENCE = `It waited ${RUN_WAIT_MAX_HOURS} hours and nothing could start it, so Loki stopped waiting. No work was done. Run it again to put it back in line.`;

/** A run nobody has heard from: no sign of life, and no word on how it ended. */
export const RUN_LOST_SENTENCE =
  "Loki heard nothing from this session for an hour, so it closed the run. Run it again to go on.";

/** A run at the ceiling on how long one may work (MAX_RUN_HOURS). */
export const runTooLongSentence = (hours: number) =>
  `It worked for ${hours} hours, the longest one run may take, so Loki closed it. Run it again to go on.`;

/** What a run closed for going quiet says (the reaper's note). */
export const RUN_WENT_QUIET_SENTENCE = `The session went quiet: no work printed for ${RUN_IDLE_RELEASE_MINUTES} minutes, so this run was closed and the next task in line could start.`;

/**
 * The reason in the reaper's own words when a run ended by a time limit, or
 * null for any other failure. Those sentences are written for a person, so a
 * surface shows them as they are instead of guessing "ran out of time".
 */
export function timeLimitReason(error: string | null | undefined): string | null {
  const text = error?.trim() ?? "";
  const ours =
    text === RUN_NEVER_STARTED_SENTENCE ||
    text === RUN_LOST_SENTENCE ||
    text === RUN_WENT_QUIET_SENTENCE ||
    /^It worked for \d+ hours, the longest one run may take/.test(text);
  return ours ? text : null;
}

/**
 * How long a command may run without the session printing anything and still
 * count as work. A long verify is quiet for the better part of an hour; a
 * server somebody left on is quiet for ever, and must not keep a working
 * place (lib/agent-execution/lane-admission) or a run open.
 */
export const QUIET_COMMAND_MAX_MS = 60 * 60_000;

/**
 * Whether a beat is work (lastProgressAt moves) or only a sign of life.
 *
 * A session at the builder's heavy-step lock is at work though it prints
 * nothing: it is waiting its turn for a typecheck or a test run, or running
 * one whose output goes to a file. Its run read as "gone quiet" after half an
 * hour and was closed, and the close took the session with it (2026-12-05).
 * A command of its own is work only up to QUIET_COMMAND_MAX_MS of silence.
 */
export function isWorkingBeat(beat: {
  outputBytes: number;
  blocked: string | null;
  busy?: string | null;
  /** How long the session has printed nothing; unknown is not silence. */
  quietMs?: number | null;
}): boolean {
  const atWork =
    Boolean(beat.busy) &&
    !(beat.busy === RUN_BUSY.COMMAND && (beat.quietMs ?? 0) >= QUIET_COMMAND_MAX_MS);
  return atWork || beat.blocked !== null || beat.outputBytes >= RUN_PROGRESS_MIN_BYTES;
}

/**
 * Why a session that prints nothing is at work all the same: it is at the
 * heavy-step lock, or a command it started is still running (a verify in the
 * background printed nothing for an hour and its run was closed as quiet,
 * 2026-12-05 21:15 UTC).
 */
export const RUN_BUSY = {
  LOCK_WAIT: "lock-wait",
  LOCK_HELD: "lock-held",
  COMMAND: "command-running",
} as const;
export type RunBusy = (typeof RUN_BUSY)[keyof typeof RUN_BUSY];
export function isRunBusy(v: unknown): v is RunBusy {
  return v === RUN_BUSY.LOCK_WAIT || v === RUN_BUSY.LOCK_HELD || v === RUN_BUSY.COMMAND;
}

/**
 * Why an agent that is not printing is not printing.
 *
 * Silence has two very different meanings and the operator can only act on
 * one. "Thinking" needs nothing; "waiting at a login prompt" needs THEM, now.
 * On 2026-09-12 a dispatch sat silent for thirteen minutes because the cloud
 * agent wanted a sign-in, and the product said only "no output" — so George
 * opened a terminal by hand to discover it. The runner can already tell these
 * apart (detectAuthFailure); it just never said so after the first 8 seconds.
 */
export const RUN_BLOCKED = {
  /** The agent needs someone to sign in before it can do anything. */
  AUTH: "auth",
  /** The agent stopped at a tool-approval prompt ("Allow execution of
   *  [Shell]? 1. Allow once …") and waits for a human to choose. */
  PERMISSION: "permission",
  /** The agent's process ended while the run was still open (crash, kill,
   *  builder restart). Nothing will print again; the row must not say
   *  Working (2026-10-21: "Working · 10 min" after a runsc kill). */
  EXITED: "exited",
} as const;
export type RunBlocked = (typeof RUN_BLOCKED)[keyof typeof RUN_BLOCKED];

export type RunProgressBeat = {
  /** PTY bytes printed since the previous beat. */
  outputBytes: number;
  /** When the PTY last printed anything (ISO). */
  lastOutputAt: string;
  /** Set when the runner can name why the terminal is quiet. */
  blocked?: RunBlocked | null;
  /** With blocked=permission: the question the agent is asking, one line. */
  question?: string | null;
  /** Set when the session is at the heavy-step lock or runs a command of its
   *  own: quiet, and at work. */
  busy?: RunBusy | null;
  /** What the agent is doing now, in a few words (lib/run-step), when the
   *  runner can read its session log. */
  step?: string;
  lastLogAt?: string;
  /** The agent's own open PR, at its checked-out HEAD, while it sits idle:
   *  the run closes Done with this link (lib/salvage-plan shippedPr). */
  shipped?: string;
  /** The branch the agent's checkout is on now. The server keeps every one a
   *  run reported (lib/run-branches); a pull request is the run's only when
   *  its head is one of them. */
  branch?: string;
  /** The remote branch the checkout pushes to, when it has one and its name
   *  differs: a pull request's head is the remote branch. */
  upstream?: string;
};

/** The longest step a beat may carry. */
export const RUN_STEP_MAX_CHARS = 160;

export function isRunProgressFresh(
  lastProgressAt: string | null | undefined,
  now = Date.now(),
): boolean {
  if (!lastProgressAt) return false;
  const t = Date.parse(lastProgressAt);
  if (Number.isNaN(t)) return false;
  return now - t < RUN_PROGRESS_FRESH_MS;
}

/** Pure decision the runner's timer makes on every tick. */
/**
 * How long a delivered run may print nothing before the runner stops assuming
 * it is thinking and goes and looks at why.
 *
 * Well inside the ten minutes after which a reader is told the run is not
 * running: the point is to have the REASON ready before the row has to say
 * anything, not to explain the silence afterwards.
 */
export const RUN_SILENCE_BEFORE_DIAGNOSIS_MS = 90_000;

export function shouldDiagnoseSilence(
  s: { bytesSinceBeat: number; lastOutputAt: number },
  now = Date.now(),
): boolean {
  return s.bytesSinceBeat <= 0 && now - s.lastOutputAt >= RUN_SILENCE_BEFORE_DIAGNOSIS_MS;
}

export function shouldBeat(
  s: {
    bytesSinceBeat: number;
    lastBeatAt: number;
    startedAt: number;
    blocked?: RunBlocked | null;
    busy?: RunBusy | null;
  },
  now = Date.now(),
): "beat" | "wait" | "stop" {
  if (now - s.startedAt > RUN_PROGRESS_MAX_MS) return "stop";
  // A blocked agent prints nothing, so the "no output, no beat" rule would
  // suppress exactly the beat that carries the reason. Silence is the message
  // here — send it, still no more than once per window. The same for one at
  // the heavy-step lock: it is quiet because it waits its turn.
  if (s.bytesSinceBeat <= 0 && !s.blocked && !s.busy) return "wait";
  if (now - s.lastBeatAt < RUN_PROGRESS_BEAT_MS) return "wait";
  return "beat";
}

/** The longest permission question a beat may carry. */
export const RUN_QUESTION_MAX_CHARS = 300;

export const PROMPT_ANSI_RE =
  /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g;

/** Pure: a screen as the lines a person reads: no colours, frames or blanks. */
export function screenLines(screen: string): string[] {
  return screen
    .replace(PROMPT_ANSI_RE, "")
    .split(/\r?\n|\r/)
    .map((l) =>
      l
        .replace(/[─━│┃╭╮╰╯┌┐└┘├┤┬┴┼═║]+/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((l) => l.length > 0);
}

/**
 * Pure: the tool-approval question an agent CLI is waiting on at the bottom of
 * its screen, or null. Covers Gemini ("Allow execution of [Shell]?" with
 * "1. Allow once"), Claude ("Do you want to proceed?" / "Yes, and don't ask
 * again"), Codex ("Allow command?" / "Yes, proceed"), Cursor ("Run this
 * command?" / "Run (once)") and Grok ("Approve" / "Deny"). Only the screen's
 * last lines count: a question the agent already got past scrolls up and is
 * followed by new work. Substrata on Antigravity, 2026-10-21: Gemini sat at
 * "Allow execution of [Shell]?" while Loki said Working.
 */
export function detectPermissionPrompt(screen: string, tailLines = 18): string | null {
  const lines = screenLines(screen).slice(-tailLines);
  const tail = lines.join("\n");
  // The choices a CLI lists under its question. These are its own words for
  // an approval and nothing else prints them.
  const choices =
    /(?:^|\n)\s*(?:[●›>❯]\s*)?1[.)]\s*(?:allow|yes|approve|run)\b|allow once|allow for this session|yes, and don'?t ask again|yes, proceed|\brun \(once\)/i;
  // Grok's are two plain words, "Approve" and "Deny", which ordinary output
  // also contains (a plan that says "approve the fix or deny it", a key hint
  // in its footer). On 9 Dec 2026 a working Grok session was reported 144
  // times as asking for permission, every time with no question on screen.
  // So the two words count only together with a question the tool asks.
  const weakChoices = /\b(?:approve|deny)\b.*\b(?:approve|deny|reject)\b/i;
  const strong = choices.test(tail);
  if (!strong && !weakChoices.test(tail)) return null;
  const question = [...lines].reverse().find(
    (l) =>
      /\?\s*$|^(?:allow|do you want|approve|run this|permission)/i.test(l) &&
      !/^\s*(?:[●›>❯]\s*)?\d[.)]/.test(l) &&
      // The line that offers the two words is the choices, not the question.
      !weakChoices.test(l),
  );
  if (!strong && !question) return null;
  return (question ?? "The agent is asking for permission to run a tool.").slice(
    0,
    RUN_QUESTION_MAX_CHARS,
  );
}

/**
 * Pure: inside a sealed build only, the Gemini approval Loki answers itself
 * with "Allow once" (the highlighted first option), or null. Gemini 0.65
 * asks even in YOLO mode when it thinks a command's flags came from untrusted
 * input ("CRITICAL SECURITY WARNING: Untrusted Command Flags Detected") — no
 * setting turns that off (its scheduler forces ASK_USER on taint risk). The
 * sealed container is the boundary that makes running it safe; outside it,
 * the question goes to the person as Needs you.
 */
export function sealedAutoApproval(
  screen: string,
  agent: string | null,
  sealed: boolean,
): string | null {
  if (!sealed || agent !== "gemini") return null;
  const question = detectPermissionPrompt(screen);
  if (!question) return null;
  const tail = screen.replace(PROMPT_ANSI_RE, "").slice(-4000);
  return /allow once/i.test(tail) ? question : null;
}

/** Quiet this long after the agent's PR matches its HEAD = the job is done. */
export const SHIPPED_IDLE_MS = 90_000;
/** How often an idle run asks git/gh whether its agent has shipped. */
export const SHIPPED_CHECK_EVERY_MS = 60_000;

export function shouldCheckShipped(
  s: { lastOutputAt: number; shipCheckedAt: number },
  now = Date.now(),
): boolean {
  return now - s.lastOutputAt >= SHIPPED_IDLE_MS && now - s.shipCheckedAt >= SHIPPED_CHECK_EVERY_MS;
}

/** A GitHub pull request URL and nothing else — the only thing `shipped` may carry. */
export const SHIPPED_PR_URL_RE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;
